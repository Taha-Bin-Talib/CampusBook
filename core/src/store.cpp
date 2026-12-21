#include "store.hpp"

#include "bankers.hpp"

#include <algorithm>
#include <chrono>
#include <stdexcept>
#include <thread>
#include <tuple>
#include <utility>

namespace {
BookResult refused(const std::string& reason) {
  return {BookStatus::REFUSED, reason};
}

// Combine repeated resource IDs and sort by ID. This defines the global lock order.
std::vector<Item> normalizeItems(const std::vector<Item>& items) {
  std::unordered_map<int, int> totals;
  for (const Item& item : items) {
    totals[item.resourceId] += item.units;
  }
  std::vector<Item> normalized;
  normalized.reserve(totals.size());
  for (const auto& entry : totals) {
    normalized.push_back({entry.first, entry.second});
  }
  std::sort(normalized.begin(), normalized.end(),
            [](const Item& lhs, const Item& rhs) {
              return lhs.resourceId < rhs.resourceId;
            });
  return normalized;
}
}  // namespace

namespace {
// In normal mode the caller already holds the resource's mutex, so these just
// read or write the slot table. In --no-locks mode they lock the mutex for
// this ONE access only. That keeps the demo's race real (the "is it free?"
// check and the "mark it booked" write are still separate steps, so two
// requests can both pass the check), but stops two threads from writing the
// same unordered_map at the same moment, which is undefined behaviour and can
// crash the daemon instead of just double-booking.
int usedAt(const std::unordered_map<int, int>& used, std::mutex& mu, bool alreadyLocked, int slot) {
  std::unique_lock<std::mutex> lock(mu, std::defer_lock);
  if (!alreadyLocked) lock.lock();
  const auto found = used.find(slot);
  return found == used.end() ? 0 : found->second;
}

// Banker's bookkeeping: `group` gives back `units` of one pool in `slot`.
void releaseHeld(std::unordered_map<int, std::unordered_map<std::string, int>>& held,
                 int slot, const std::string& group, int units) {
  const auto bySlot = held.find(slot);
  if (bySlot == held.end()) return;
  const auto byGroup = bySlot->second.find(group);
  if (byGroup == bySlot->second.end()) return;
  byGroup->second -= units;
  if (byGroup->second <= 0) bySlot->second.erase(byGroup);
  if (bySlot->second.empty()) held.erase(bySlot);
}

void addUsed(std::unordered_map<int, int>& used, std::mutex& mu, bool alreadyLocked, int slot, int delta) {
  std::unique_lock<std::mutex> lock(mu, std::defer_lock);
  if (!alreadyLocked) lock.lock();
  int& value = used[slot];
  value += delta;
  if (value <= 0) used.erase(slot);
}
}  // namespace

Store::Store(bool locking) : locking_(locking) {}

void Store::load(const std::vector<Resource>& resources,
                 const std::vector<BookRequest>& existing) {
  // load() is a startup/state-rebuild operation and must run before worker threads start.
  resources_.clear();
  equipmentIds_.clear();
  claims_.clear();  // claims are not stored in the database; groups declare them again
  {
    std::lock_guard<std::mutex> guard(bookingsMutex_);
    bookings_.clear();
  }
  booked_.store(0);
  refused_.store(0);
  waitlisted_.store(0);
  requests_.store(0);

  for (const Resource& resource : resources) {
    if (resource.units <= 0 || resources_.count(resource.id) != 0) {
      throw std::invalid_argument("invalid or duplicate resource");
    }
    resources_.emplace(resource.id,
                       std::make_unique<ResourceState>(resource));
    if (resource.kind == Kind::EQUIPMENT) equipmentIds_.push_back(resource.id);
  }
  std::sort(equipmentIds_.begin(), equipmentIds_.end());

  // Restored bookings populate capacity but are not counted as new requests.
  for (const BookRequest& request : existing) {
    if (request.slotStart < 0 || request.slotEnd <= request.slotStart) {
      throw std::invalid_argument("invalid existing booking range");
    }
    const std::vector<Item> items = normalizeItems(request.items);
    if (items.empty()) {
      throw std::invalid_argument("existing booking has no items");
    }
    for (const Item& item : items) {
      const auto found = resources_.find(item.resourceId);
      if (item.units <= 0 || found == resources_.end() ||
          item.units > found->second->resource.units) {
        throw std::invalid_argument("invalid existing booking item");
      }
      ResourceState& state = *found->second;
      for (int slot = request.slotStart; slot < request.slotEnd; ++slot) {
        int& used = state.used[slot];
        if (used + item.units > state.resource.units) {
          throw std::invalid_argument("existing bookings exceed capacity");
        }
        used += item.units;
        if (locking_ && state.resource.kind == Kind::EQUIPMENT) {
          state.held[slot][request.groupId] += item.units;
        }
      }
    }
    if (!bookings_.emplace(request.bookingId, request).second) {
      throw std::invalid_argument("duplicate existing booking id");
    }
  }
}

BookResult Store::book(const BookRequest& req) {
  requests_.fetch_add(1);
  const auto refuse = [this](const std::string& reason) {
    refused_.fetch_add(1);
    return refused(reason);
  };

  if (req.slotStart < 0 || req.slotEnd <= req.slotStart) {
    return refuse("INVALID_RANGE");
  }
  const std::vector<Item> items = normalizeItems(req.items);
  if (items.empty()) {
    throw std::invalid_argument("booking has no items");  // protocol: BAD_REQUEST
  }

  std::vector<ResourceState*> states;
  states.reserve(items.size());
  for (const Item& item : items) {
    if (item.units <= 0) {
      throw std::invalid_argument("units must be at least 1");  // protocol: BAD_REQUEST
    }
    const auto found = resources_.find(item.resourceId);
    if (found == resources_.end()) {
      throw std::out_of_range("unknown resource id");  // protocol: UNKNOWN_RESOURCE
    }
    states.push_back(found->second.get());
  }

  // Every multi-resource request acquires locks in ascending resource ID order.
  // A request for equipment locks every equipment pool (still in ID order),
  // because the Banker's check below must see all pools at once.
  std::vector<std::unique_lock<std::mutex>> locks;
  if (locking_) {
    const std::vector<ResourceState*> toLock = lockSet(items);
    locks.reserve(toLock.size());
    for (ResourceState* state : toLock) {
      locks.emplace_back(state->mutex);
    }
  }

  // Check all requested slots before changing any resource: this is all-or-nothing.
  for (std::size_t i = 0; i < items.size(); ++i) {
    ResourceState& state = *states[i];
    for (int slot = req.slotStart; slot < req.slotEnd; ++slot) {
      const int inUse = usedAt(state.used, state.mutex, locking_, slot);
      if (inUse + items[i].units > state.resource.units) {
        if (req.waitlist) return refuse("WAITLIST_NOT_IMPLEMENTED");  // Sprint 3 (M1)
        // Contract reasons (AGENTS.md 5.3): a lab is taken, a pool is short.
        return refuse(state.resource.kind == Kind::LAB ? "SLOT_TAKEN" : "INSUFFICIENT_UNITS");
      }
    }
  }

  // Banker's algorithm (task 2.4): grant equipment only if every slot stays in a
  // safe state. Skipped with --no-locks, which turns off every guarantee.
  if (locking_) {
    const std::string reason = bankersCheck(req.groupId, req.slotStart, req.slotEnd, items);
    if (!reason.empty()) return refuse(reason);
  }

  // Assignment-required race window. With locking off, competing requests can
  // all pass the check before any of them marks the slot as occupied.
  if (!locking_) {
    std::this_thread::sleep_for(std::chrono::microseconds(100));
  }

  // Apply resource changes while their per-resource locks are held.
  for (std::size_t i = 0; i < items.size(); ++i) {
    ResourceState& state = *states[i];
    for (int slot = req.slotStart; slot < req.slotEnd; ++slot) {
      addUsed(state.used, state.mutex, locking_, slot, items[i].units);
      if (locking_ && state.resource.kind == Kind::EQUIPMENT) {
        state.held[slot][req.groupId] += items[i].units;
      }
    }
  }

  // The global mutex protects only the booking map. It is never held while
  // checking capacity, sleeping, or updating resource slot usage.
  bool inserted = false;
  {
    std::lock_guard<std::mutex> guard(bookingsMutex_);
    inserted = bookings_.emplace(req.bookingId, req).second;
  }

  if (!inserted) {
    // A duplicate booking ID may race on two disjoint resources. Roll back
    // this request before releasing its resource locks.
    for (std::size_t i = 0; i < items.size(); ++i) {
      ResourceState& state = *states[i];
      for (int slot = req.slotStart; slot < req.slotEnd; ++slot) {
        addUsed(state.used, state.mutex, locking_, slot, -items[i].units);
        if (locking_ && state.resource.kind == Kind::EQUIPMENT) {
          releaseHeld(state.held, slot, req.groupId, items[i].units);
        }
      }
    }
    return refuse("DUPLICATE_BOOKING_ID");
  }

  booked_.fetch_add(1);
  return {BookStatus::BOOKED, ""};
}

std::vector<long> Store::cancel(long bookingId) {
  BookRequest request;
  {
    // Remove/copy the record under the map lock, then release it before taking
    // resource locks. This avoids a map-lock/resource-lock cycle with book().
    std::lock_guard<std::mutex> guard(bookingsMutex_);
    const auto found = bookings_.find(bookingId);
    if (found == bookings_.end()) {
      throw std::out_of_range("unknown booking id");
    }
    request = found->second;
    bookings_.erase(found);
  }

  const std::vector<Item> items = normalizeItems(request.items);
  std::vector<ResourceState*> states;
  states.reserve(items.size());
  for (const Item& item : items) {
    const auto found = resources_.find(item.resourceId);
    if (found == resources_.end()) {
      throw std::logic_error("booking references missing resource");
    }
    states.push_back(found->second.get());
  }

  std::vector<std::unique_lock<std::mutex>> locks;
  if (locking_) {
    locks.reserve(states.size());
    for (ResourceState* state : states) {
      locks.emplace_back(state->mutex);
    }
  }
  for (std::size_t i = 0; i < items.size(); ++i) {
    ResourceState& state = *states[i];
    for (int slot = request.slotStart; slot < request.slotEnd; ++slot) {
      addUsed(state.used, state.mutex, locking_, slot, -items[i].units);
      if (locking_ && state.resource.kind == Kind::EQUIPMENT) {
        releaseHeld(state.held, slot, request.groupId, items[i].units);
      }
    }
  }
  return {};
}

// CLAIM (task 2.4): a group declares the most of each equipment pool it may
// need in [slotStart, slotEnd) -- the Banker's "Max" row for that group. A new
// claim replaces the group's earlier claim for the same pools and slots. It is
// refused if it is less than the group already holds, more than the pool has,
// or if declaring it would make some slot unsafe.
BookResult Store::claim(const std::string& groupId, int slotStart, int slotEnd,
                        const std::vector<Item>& max) {
  if (slotStart < 0 || slotEnd <= slotStart) return refused("INVALID_RANGE");
  const std::vector<Item> items = normalizeItems(max);
  if (items.empty()) throw std::invalid_argument("claim has no items");
  for (const Item& item : items) {
    if (item.units <= 0) throw std::invalid_argument("units must be at least 1");
    const auto found = resources_.find(item.resourceId);
    if (found == resources_.end()) throw std::out_of_range("unknown resource id");
    if (found->second->resource.kind != Kind::EQUIPMENT) {
      throw std::invalid_argument("claims are only for equipment pools, not labs");
    }
    if (item.units > found->second->resource.units) return refused("INSUFFICIENT_UNITS");
  }

  // Claims are shared Banker's state: take every equipment lock, in ID order.
  std::vector<std::unique_lock<std::mutex>> locks;
  locks.reserve(equipmentIds_.size());
  for (int id : equipmentIds_) locks.emplace_back(resources_.at(id)->mutex);

  // Remember the old values so a refused claim changes nothing.
  std::vector<std::tuple<int, int, int, bool>> previous;  // slot, resource, old max, existed
  for (int slot = slotStart; slot < slotEnd; ++slot) {
    for (const Item& item : items) {
      const int heldNow = [&] {
        const ResourceState& state = *resources_.at(item.resourceId);
        const auto bySlot = state.held.find(slot);
        if (bySlot == state.held.end()) return 0;
        const auto byGroup = bySlot->second.find(groupId);
        return byGroup == bySlot->second.end() ? 0 : byGroup->second;
      }();
      if (item.units < heldNow) {
        for (auto it = previous.rbegin(); it != previous.rend(); ++it) {
          auto& byResource = claims_[std::get<0>(*it)][groupId];
          if (std::get<3>(*it)) byResource[std::get<1>(*it)] = std::get<2>(*it);
          else byResource.erase(std::get<1>(*it));
        }
        return refused("EXCEEDS_CLAIM");  // cannot claim less than already held
      }
      auto& byResource = claims_[slot][groupId];
      const auto old = byResource.find(item.resourceId);
      previous.emplace_back(slot, item.resourceId, old == byResource.end() ? 0 : old->second,
                            old != byResource.end());
      byResource[item.resourceId] = item.units;
    }
  }

  // A larger Max means a larger Need, which can make a slot unsafe.
  const std::string reason = bankersCheck(groupId, slotStart, slotEnd, {});
  if (!reason.empty()) {
    for (auto it = previous.rbegin(); it != previous.rend(); ++it) {
      auto& byResource = claims_[std::get<0>(*it)][groupId];
      if (std::get<3>(*it)) byResource[std::get<1>(*it)] = std::get<2>(*it);
      else byResource.erase(std::get<1>(*it));
    }
    return refused(reason);
  }
  return {BookStatus::BOOKED, ""};  // the protocol replies "CLAIMED"
}

std::vector<Store::ResourceState*> Store::lockSet(const std::vector<Item>& items) const {
  std::vector<int> ids;
  bool needsEquipment = false;
  for (const Item& item : items) {
    ids.push_back(item.resourceId);
    if (resources_.at(item.resourceId)->resource.kind == Kind::EQUIPMENT) needsEquipment = true;
  }
  if (needsEquipment) ids.insert(ids.end(), equipmentIds_.begin(), equipmentIds_.end());
  std::sort(ids.begin(), ids.end());
  ids.erase(std::unique(ids.begin(), ids.end()), ids.end());

  std::vector<ResourceState*> states;
  states.reserve(ids.size());
  for (int id : ids) states.push_back(resources_.at(id).get());
  return states;
}

std::string Store::bankersCheck(const std::string& groupId, int slotStart, int slotEnd,
                                const std::vector<Item>& items) const {
  // Units of each pool this request adds for `groupId`.
  std::unordered_map<int, int> extra;
  for (const Item& item : items) {
    if (resources_.at(item.resourceId)->resource.kind == Kind::EQUIPMENT) {
      extra[item.resourceId] += item.units;
    }
  }
  if (extra.empty() && items.size() > 0) return "";  // labs only: nothing to check
  const std::size_t types = equipmentIds_.size();
  if (types == 0) return "";

  for (int slot = slotStart; slot < slotEnd; ++slot) {
    // The processes in this slot: every group that holds or has claimed any
    // pool, plus the requester.
    std::vector<std::string> groups{groupId};
    std::unordered_map<std::string, std::size_t> row{{groupId, 0}};
    const auto addGroup = [&](const std::string& g) {
      if (row.emplace(g, groups.size()).second) groups.push_back(g);
    };
    for (int id : equipmentIds_) {
      const ResourceState& state = *resources_.at(id);
      const auto bySlot = state.held.find(slot);
      if (bySlot != state.held.end()) {
        for (const auto& entry : bySlot->second) addGroup(entry.first);
      }
    }
    const auto claimsHere = claims_.find(slot);
    if (claimsHere != claims_.end()) {
      for (const auto& entry : claimsHere->second) addGroup(entry.first);
    }

    // Build Available, Allocation and Max with the request already granted.
    std::vector<int> available(types);
    std::vector<std::vector<int>> allocation(groups.size(), std::vector<int>(types, 0));
    std::vector<std::vector<int>> maximum(groups.size(), std::vector<int>(types, 0));
    for (std::size_t j = 0; j < types; ++j) {
      const int id = equipmentIds_[j];
      const ResourceState& state = *resources_.at(id);
      const auto usedHere = state.used.find(slot);
      const int requested = extra.count(id) ? extra.at(id) : 0;
      available[j] = state.resource.units -
                     (usedHere == state.used.end() ? 0 : usedHere->second) - requested;

      const auto bySlot = state.held.find(slot);
      if (bySlot != state.held.end()) {
        for (const auto& entry : bySlot->second) allocation[row.at(entry.first)][j] = entry.second;
      }
      allocation[0][j] += requested;  // row 0 is the requester

      for (std::size_t g = 0; g < groups.size(); ++g) {
        int declared = allocation[g][j];  // no claim: Max = what it holds
        if (claimsHere != claims_.end()) {
          const auto byGroup = claimsHere->second.find(groups[g]);
          if (byGroup != claimsHere->second.end()) {
            const auto c = byGroup->second.find(id);
            if (c != byGroup->second.end()) {
              if (allocation[g][j] > c->second) return "EXCEEDS_CLAIM";
              declared = c->second;
            }
          }
        }
        maximum[g][j] = declared;
      }
    }
    if (!isSafe(available, maximum, allocation)) return "UNSAFE_STATE";
  }
  return "";
}

std::vector<SlotFree> Store::query(int resourceId, int slotStart, int slotEnd) {
  const auto found = resources_.find(resourceId);
  if (found == resources_.end()) {
    throw std::out_of_range("unknown resource id");
  }
  if (slotStart < 0 || slotEnd < slotStart) {
    throw std::invalid_argument("invalid query range");
  }

  // Always lock, even with --no-locks: query only reads, holds one mutex, and
  // must not read the slot table while a booking thread is changing it.
  ResourceState& state = *found->second;
  std::lock_guard<std::mutex> lock(state.mutex);

  std::vector<SlotFree> result;
  result.reserve(static_cast<std::size_t>(slotEnd - slotStart));
  for (int slot = slotStart; slot < slotEnd; ++slot) {
    const auto used = state.used.find(slot);
    const int inUse = used == state.used.end() ? 0 : used->second;
    result.push_back({slot, state.resource.units - inUse});
  }
  return result;
}

Stats Store::stats() const {
  return {booked_.load(), refused_.load(), waitlisted_.load(), requests_.load()};
}
