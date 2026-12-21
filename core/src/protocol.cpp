// Owner: M1 (task 1.4). Turns one JSON request line into one JSON reply line.
// Protocol: AGENTS.md section 5.3. Never throws: every failure becomes a reply.
#include "protocol.hpp"

#include <atomic>
#include <climits>
#include <mutex>
#include <shared_mutex>
#include <stdexcept>
#include <string>
#include <vector>

#include "json.hpp"
#include "store.hpp"

using json = nlohmann::json;

namespace {

// Longest slot range one request may touch (14 days of 30-minute slots).
// Stops a single request from looping over millions of slots.
constexpr long long kMaxRangeSlots = 14 * 48;

std::atomic<std::size_t> gWorkerCount{0};

// LOAD replaces the whole store, and Store::load() is not safe to run while
// other requests use the store. So LOAD takes this lock exclusively and every
// other op takes it shared: normal requests still run in parallel (their
// safety comes from the per-resource locks inside Store), but none runs
// during a LOAD.
std::shared_mutex gLoadLock;

// Thrown while reading a request; becomes an error reply with this code.
struct ProtocolError {
  std::string code;
  std::string message;
};

[[noreturn]] void bad(const std::string& message) {
  throw ProtocolError{"BAD_REQUEST", message};
}

const json& field(const json& obj, const char* name) {
  const auto it = obj.find(name);
  if (it == obj.end()) bad(std::string("missing field '") + name + "'");
  return *it;
}

long long getInteger(const json& obj, const char* name, long long lo, long long hi) {
  const json& v = field(obj, name);
  if (!v.is_number_integer()) bad(std::string("'") + name + "' must be an integer");
  // Read as signed first; values above LLONG_MAX arrive as unsigned.
  if (v.is_number_unsigned() && v.get<unsigned long long>() > static_cast<unsigned long long>(LLONG_MAX)) {
    bad(std::string("'") + name + "' is out of range");
  }
  const long long n = v.get<long long>();
  if (n < lo || n > hi) bad(std::string("'") + name + "' is out of range");
  return n;
}

int getInt(const json& obj, const char* name, int lo = INT_MIN, int hi = INT_MAX) {
  return static_cast<int>(getInteger(obj, name, lo, hi));
}

std::string getString(const json& obj, const char* name) {
  const json& v = field(obj, name);
  if (!v.is_string()) bad(std::string("'") + name + "' must be a string");
  return v.get<std::string>();
}

bool getBool(const json& obj, const char* name) {
  const json& v = field(obj, name);
  if (!v.is_boolean()) bad(std::string("'") + name + "' must be true or false");
  return v.get<bool>();
}

const json& getArray(const json& obj, const char* name) {
  const json& v = field(obj, name);
  if (!v.is_array()) bad(std::string("'") + name + "' must be an array");
  return v;
}

void checkRange(int slotStart, int slotEnd) {
  if (static_cast<long long>(slotEnd) - slotStart > kMaxRangeSlots) {
    bad("slot range is longer than 14 days");
  }
}

std::vector<Item> getItems(const json& obj, const char* name) {
  std::vector<Item> items;
  for (const json& it : getArray(obj, name)) {
    if (!it.is_object()) bad(std::string("each entry of '") + name + "' must be an object");
    items.push_back({getInt(it, "resourceId"), getInt(it, "units")});
  }
  return items;
}

BookRequest getBookRequest(const json& obj, bool waitlistRequired) {
  BookRequest r;
  r.bookingId = static_cast<long>(getInteger(obj, "bookingId", 1, LONG_MAX));
  r.groupId = getString(obj, "groupId");
  r.slotStart = getInt(obj, "slotStart");
  r.slotEnd = getInt(obj, "slotEnd");
  checkRange(r.slotStart, r.slotEnd);
  r.items = getItems(obj, "items");
  r.waitlist = waitlistRequired ? getBool(obj, "waitlist") : false;
  return r;
}

Kind getKind(const json& obj) {
  const std::string kind = getString(obj, "kind");
  if (kind == "LAB") return Kind::LAB;
  if (kind == "EQUIPMENT") return Kind::EQUIPMENT;
  bad("'kind' must be LAB or EQUIPMENT");
}

json bookReply(const BookResult& r) {
  json out;
  switch (r.status) {
    case BookStatus::BOOKED:     out["status"] = "BOOKED"; break;
    case BookStatus::WAITLISTED: out["status"] = "WAITLISTED"; break;
    case BookStatus::REFUSED:    out["status"] = "REFUSED"; out["reason"] = r.reason; break;
  }
  return out;
}

// ---- one function per op; each returns the reply's fields (without id/ok) ----

json opLoad(const json& req, Store& store) {
  std::vector<Resource> resources;
  for (const json& r : getArray(req, "resources")) {
    if (!r.is_object()) bad("each resource must be an object");
    resources.push_back({getInt(r, "id"), getKind(r), getInt(r, "units", 1), getBool(r, "restricted")});
  }
  std::vector<BookRequest> bookings;
  for (const json& b : getArray(req, "bookings")) {
    if (!b.is_object()) bad("each booking must be an object");
    bookings.push_back(getBookRequest(b, /*waitlistRequired=*/false));
  }
  std::unique_lock<std::shared_mutex> exclusive(gLoadLock);
  try {
    store.load(resources, bookings);
  } catch (const std::invalid_argument& e) {
    bad(std::string("LOAD rejected: ") + e.what());
  }
  return {{"loaded", {{"resources", resources.size()}, {"bookings", bookings.size()}}}};
}

json opBook(const json& req, Store& store) {
  const BookRequest r = getBookRequest(req, /*waitlistRequired=*/true);
  BookResult result;
  try {
    std::shared_lock<std::shared_mutex> shared(gLoadLock);
    result = store.book(r);
  } catch (const std::out_of_range& e) {
    throw ProtocolError{"UNKNOWN_RESOURCE", e.what()};
  } catch (const std::invalid_argument& e) {
    bad(e.what());
  }
  json out = bookReply(result);
  out["bookingId"] = r.bookingId;
  return out;
}

json opCancel(const json& req, Store& store) {
  const long bookingId = static_cast<long>(getInteger(req, "bookingId", 1, LONG_MAX));
  std::vector<long> promoted;
  try {
    std::shared_lock<std::shared_mutex> shared(gLoadLock);
    promoted = store.cancel(bookingId);
  } catch (const std::out_of_range&) {
    throw ProtocolError{"UNKNOWN_BOOKING", "no booking with id " + std::to_string(bookingId)};
  }
  return {{"status", "CANCELLED"}, {"bookingId", bookingId}, {"promoted", promoted}};
}

json opClaim(const json& req, Store& store) {
  const std::string groupId = getString(req, "groupId");
  const int slotStart = getInt(req, "slotStart");
  const int slotEnd = getInt(req, "slotEnd");
  checkRange(slotStart, slotEnd);
  const std::vector<Item> max = getItems(req, "max");
  BookResult result;
  try {
    std::shared_lock<std::shared_mutex> shared(gLoadLock);
    result = store.claim(groupId, slotStart, slotEnd, max);
  } catch (const std::out_of_range& e) {
    throw ProtocolError{"UNKNOWN_RESOURCE", e.what()};
  } catch (const std::invalid_argument& e) {
    bad(e.what());
  }
  if (result.status == BookStatus::REFUSED) return {{"status", "REFUSED"}, {"reason", result.reason}};
  return {{"status", "CLAIMED"}};
}

json opQuery(const json& req, Store& store) {
  const int resourceId = getInt(req, "resourceId");
  const int slotStart = getInt(req, "slotStart");
  const int slotEnd = getInt(req, "slotEnd");
  checkRange(slotStart, slotEnd);
  std::vector<SlotFree> slots;
  try {
    std::shared_lock<std::shared_mutex> shared(gLoadLock);
    slots = store.query(resourceId, slotStart, slotEnd);
  } catch (const std::out_of_range&) {
    throw ProtocolError{"UNKNOWN_RESOURCE", "no resource with id " + std::to_string(resourceId)};
  } catch (const std::invalid_argument& e) {
    bad(e.what());
  }
  json list = json::array();
  for (const SlotFree& s : slots) list.push_back({{"slot", s.slot}, {"free", s.free}});
  return {{"slots", list}};
}

json opStats(Store& store) {
  Stats s;
  {
    std::shared_lock<std::shared_mutex> shared(gLoadLock);
    s = store.stats();
  }
  return {{"stats", {{"booked", s.booked}, {"refused", s.refused}, {"waitlisted", s.waitlisted},
                     {"requests", s.requests}, {"workers", gWorkerCount.load()}}}};
}

std::string errorReply(const json& id, const std::string& code, const std::string& message) {
  json out = {{"id", id}, {"ok", false}, {"error", {{"code", code}, {"message", message}}}};
  return out.dump();
}

}  // namespace

void setProtocolWorkerCount(std::size_t workers) { gWorkerCount.store(workers); }

std::string handleLine(const std::string& line, Store& store) {
  // allow_exceptions=false: bad JSON gives a "discarded" value instead of throwing.
  const json req = json::parse(line, nullptr, /*allow_exceptions=*/false);
  if (req.is_discarded()) return errorReply(nullptr, "BAD_REQUEST", "line is not valid JSON");
  if (!req.is_object()) return errorReply(nullptr, "BAD_REQUEST", "request must be a JSON object");

  // Echo the id back if it is a string; otherwise reply with null so the
  // client can still see which line failed.
  const auto idIt = req.find("id");
  const json id = (idIt != req.end() && idIt->is_string()) ? *idIt : json(nullptr);

  try {
    if (id.is_null()) bad("missing string field 'id'");
    const std::string op = getString(req, "op");

    json out;
    if (op == "PING")        out = {{"status", "PONG"}};
    else if (op == "LOAD")   out = opLoad(req, store);
    else if (op == "BOOK")   out = opBook(req, store);
    else if (op == "CANCEL") out = opCancel(req, store);
    else if (op == "CLAIM")  out = opClaim(req, store);
    else if (op == "QUERY")  out = opQuery(req, store);
    else if (op == "STATS")  out = opStats(store);
    else throw ProtocolError{"UNKNOWN_OP", "unknown op '" + op + "'"};

    // Reply = id + ok + the op's own fields.
    json reply = {{"id", id}, {"ok", true}};
    reply.update(out);
    return reply.dump();
  } catch (const ProtocolError& e) {
    return errorReply(id, e.code, e.message);
  } catch (const std::exception& e) {
    return errorReply(id, "INTERNAL", e.what());
  }
}
