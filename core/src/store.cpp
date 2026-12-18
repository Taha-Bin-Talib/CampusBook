#include "store.hpp"

#include <algorithm>
#include <chrono>
#include <stdexcept>
#include <thread>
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
  }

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
  std::vector<std::unique_lock<std::mutex>> locks;
  if (locking_) {
    locks.reserve(states.size());
    for (ResourceState* state : states) {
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
    }
  }
  return {};
}

BookResult Store::claim(const std::string& groupId, int slotStart, int slotEnd,
                        const std::vector<Item>& max) {
  (void)groupId;
  (void)slotStart;
  (void)slotEnd;
  (void)max;
  return refused("NOT_IMPLEMENTED");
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
