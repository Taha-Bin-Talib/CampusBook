// Owner: M1 (task 2.4). Tests for the Banker's algorithm (isSafe) and for how
// the Store uses it to grant or refuse equipment bookings and claims.
#include <atomic>
#include <stdexcept>
#include <thread>
#include <vector>

#include "bankers.hpp"
#include "doctest.h"
#include "json.hpp"
#include "protocol.hpp"
#include "store.hpp"

namespace {

// The textbook example (Silberschatz, Operating System Concepts): 5 processes
// P0..P4 and 3 resource types A, B, C with 10, 5 and 7 instances.
const std::vector<std::vector<int>> kMax = {
    {7, 5, 3}, {3, 2, 2}, {9, 0, 2}, {2, 2, 2}, {4, 3, 3}};
const std::vector<std::vector<int>> kAllocation = {
    {0, 1, 0}, {2, 0, 0}, {3, 0, 2}, {2, 1, 1}, {0, 0, 2}};
const std::vector<int> kAvailable = {3, 3, 2};

// Grants `request` to `process` in the given state; returns whether the result is safe.
bool grant(std::vector<int>& available, std::vector<std::vector<int>>& allocation,
           int process, const std::vector<int>& request) {
  for (std::size_t r = 0; r < request.size(); ++r) {
    available[r] -= request[r];
    allocation[process][r] += request[r];
  }
  return isSafe(available, kMax, allocation);
}

BookRequest equipment(long id, const std::string& group, int units, int resourceId = 10) {
  return {id, group, 100, 101, {{resourceId, units}}, false};
}

}  // namespace

TEST_CASE("bankers: textbook 5-process, 3-resource example") {
  // Safe: the order P1, P3, P4, P0, P2 lets everyone finish.
  CHECK(isSafe(kAvailable, kMax, kAllocation));

  std::vector<int> available = kAvailable;
  std::vector<std::vector<int>> allocation = kAllocation;
  // P1 asks for (1,0,2): Available becomes (2,3,0) and the state is still safe
  // (order P1, P3, P4, P0, P2), so the textbook grants it.
  REQUIRE(grant(available, allocation, 1, {1, 0, 2}));
  // Then P0 asks for (0,2,0): Available would be (2,1,0). No process's Need fits
  // in that, so the state would be unsafe and P0 must wait.
  std::vector<int> availableP0 = available;
  std::vector<std::vector<int>> allocationP0 = allocation;
  CHECK_FALSE(grant(availableP0, allocationP0, 0, {0, 2, 0}));
}

TEST_CASE("bankers: edge cases") {
  CHECK(isSafe({5}, {}, {}));                     // no processes: trivially safe
  CHECK(isSafe({0}, {{2}}, {{2}}));               // holds its whole Max: can finish
  CHECK_FALSE(isSafe({0}, {{3}}, {{2}}));         // needs 1 more, none available
  CHECK_FALSE(isSafe({-1}, {{1}}, {{1}}));        // more handed out than exists
  CHECK_THROWS_AS(isSafe({1, 1}, {{1}}, {{0}}), std::invalid_argument);       // wrong columns
  CHECK_THROWS_AS(isSafe({1}, {{1}}, {{0}, {0}}), std::invalid_argument);     // wrong rows
  CHECK_THROWS_AS(isSafe({1}, {{1}}, {{2}}), std::invalid_argument);          // allocation > max
}

TEST_CASE("store: an unsafe equipment request is refused with UNSAFE_STATE") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}, {10, Kind::EQUIPMENT, 10, false}}, {});
  // Two groups each declare they may need 8 of the 10 kits in slot 100.
  REQUIRE(store.claim("g1", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);
  REQUIRE(store.claim("g2", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);

  // g1 takes 4: 6 left. g1 still needs 4 <= 6, finishes, then g2 can: safe.
  CHECK(store.book(equipment(1, "g1", 4)).status == BookStatus::BOOKED);
  // g1 asks past its own claim: 4 held + 5 = 9 > 8 (the 5 kits are there).
  CHECK(store.book(equipment(4, "g1", 5)).reason == "EXCEEDS_CLAIM");
  // g2 asks for 3: 3 left, g1 needs 4 and g2 needs 5. Nobody can finish: unsafe.
  const BookResult unsafe = store.book(equipment(2, "g2", 3));
  CHECK(unsafe.status == BookStatus::REFUSED);
  CHECK(unsafe.reason == "UNSAFE_STATE");
  // The capacity was there (3 <= 6), so this is Banker's, not INSUFFICIENT_UNITS.
  CHECK(store.query(10, 100, 101).front().free == 6);
  // g2 asks for only 2: 4 left, g1 can finish (needs 4), then g2: safe.
  CHECK(store.book(equipment(3, "g2", 2)).status == BookStatus::BOOKED);

  // When g1 cancels, g2's bigger request becomes safe.
  store.cancel(1);
  CHECK(store.book(equipment(5, "g2", 3)).status == BookStatus::BOOKED);

  // Labs are not part of Banker's: a lab booking in the same slot is unaffected.
  CHECK(store.book({6, "g1", 100, 101, {{1, 1}}, false}).status == BookStatus::BOOKED);
}

TEST_CASE("store: without claims every request is safe up to capacity") {
  Store store(true);
  store.load({{10, Kind::EQUIPMENT, 3, false}}, {});
  CHECK(store.book(equipment(1, "a", 2)).status == BookStatus::BOOKED);
  CHECK(store.book(equipment(2, "b", 1)).status == BookStatus::BOOKED);
  CHECK(store.book(equipment(3, "c", 1)).reason == "INSUFFICIENT_UNITS");
}

TEST_CASE("store: claims are checked and a refused claim changes nothing") {
  Store store(true);
  store.load({{10, Kind::EQUIPMENT, 10, false}, {1, Kind::LAB, 1, false}}, {});
  REQUIRE(store.book(equipment(1, "g1", 4)).status == BookStatus::BOOKED);
  REQUIRE(store.book(equipment(2, "g2", 4)).status == BookStatus::BOOKED);

  CHECK(store.claim("g1", 100, 101, {{10, 3}}).reason == "EXCEEDS_CLAIM");      // less than held
  CHECK(store.claim("g1", 100, 101, {{10, 11}}).reason == "INSUFFICIENT_UNITS"); // more than exists
  CHECK(store.claim("g1", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);    // safe: g2 can finish first
  // g2 claiming 8 too: both need 4, only 2 left. Unsafe, so refused...
  CHECK(store.claim("g2", 100, 101, {{10, 8}}).reason == "UNSAFE_STATE");
  // ...and g2 still has no claim, so a small extra booking is fine.
  CHECK(store.book(equipment(3, "g2", 1)).status == BookStatus::BOOKED);

  CHECK(store.claim("g1", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);   // replacing is allowed
  CHECK(store.claim("g1", 5, 5, {{10, 1}}).reason == "INVALID_RANGE");
  CHECK_THROWS_AS(store.claim("g1", 100, 101, {{1, 1}}), std::invalid_argument);  // a lab
  CHECK_THROWS_AS(store.claim("g1", 100, 101, {{99, 1}}), std::out_of_range);     // unknown
}

TEST_CASE("store: LOAD restores who holds what, so Banker's still applies after a restart") {
  Store store(true);
  store.load({{10, Kind::EQUIPMENT, 10, false}}, {equipment(1, "g1", 4)});
  REQUIRE(store.claim("g1", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);
  REQUIRE(store.claim("g2", 100, 101, {{10, 8}}).status == BookStatus::BOOKED);
  CHECK(store.book(equipment(2, "g2", 3)).reason == "UNSAFE_STATE");
  store.cancel(1);  // the restored booking can be cancelled like any other
  CHECK(store.book(equipment(3, "g2", 3)).status == BookStatus::BOOKED);
}

TEST_CASE("store: concurrent equipment bookings and claims stay consistent") {
  // Run under `make tsan` too. Every equipment request takes all equipment locks
  // in id order, so there is no data race and no deadlock.
  Store store(true);
  store.load({{10, Kind::EQUIPMENT, 12, false}, {11, Kind::EQUIPMENT, 12, false}}, {});
  std::atomic<int> booked{0};
  std::vector<std::thread> threads;
  for (int t = 0; t < 40; ++t) {
    threads.emplace_back([&store, &booked, t] {
      const std::string group = "g" + std::to_string(t % 4);
      if (t % 10 == 0) store.claim(group, 100, 101, {{10, 6}, {11, 6}});
      const int pool = (t % 2 == 0) ? 10 : 11;
      // Some requests ask for both pools, in either order: normalising sorts them.
      std::vector<Item> items = {{pool, 1}};
      if (t % 3 == 0) items.push_back({pool == 10 ? 11 : 10, 1});
      if (store.book({1000L + t, group, 100, 101, items, false}).status == BookStatus::BOOKED) {
        booked.fetch_add(1);
      }
    });
  }
  for (auto& th : threads) th.join();
  CHECK(booked.load() > 0);
  CHECK(store.query(10, 100, 101).front().free >= 0);
  CHECK(store.query(11, 100, 101).front().free >= 0);
}

TEST_CASE("protocol: CLAIM and an unsafe BOOK over JSON") {
  using json = nlohmann::json;
  Store store(true);
  const auto call = [&store](const std::string& line) { return json::parse(handleLine(line, store)); };
  call(R"({"id":"L","op":"LOAD","resources":[{"id":1,"kind":"LAB","units":1,"restricted":false},)"
       R"({"id":10,"kind":"EQUIPMENT","units":10,"restricted":false}],"bookings":[]})");

  CHECK(call(R"({"id":"c1","op":"CLAIM","groupId":"g1","slotStart":100,"slotEnd":101,"max":[{"resourceId":10,"units":8}]})")["status"] == "CLAIMED");
  CHECK(call(R"({"id":"c2","op":"CLAIM","groupId":"g2","slotStart":100,"slotEnd":101,"max":[{"resourceId":10,"units":8}]})")["status"] == "CLAIMED");
  CHECK(call(R"({"id":"b1","op":"BOOK","bookingId":1,"groupId":"g1","slotStart":100,"slotEnd":101,"items":[{"resourceId":10,"units":4}],"waitlist":false})")["status"] == "BOOKED");
  const json r = call(R"({"id":"b2","op":"BOOK","bookingId":2,"groupId":"g2","slotStart":100,"slotEnd":101,"items":[{"resourceId":10,"units":3}],"waitlist":false})");
  CHECK(r["status"] == "REFUSED");
  CHECK(r["reason"] == "UNSAFE_STATE");

  CHECK(call(R"({"id":"c3","op":"CLAIM","groupId":"g1","slotStart":100,"slotEnd":101,"max":[{"resourceId":1,"units":1}]})")["error"]["code"] == "BAD_REQUEST");
  CHECK(call(R"({"id":"c4","op":"CLAIM","groupId":"g1","slotStart":100,"slotEnd":101,"max":[{"resourceId":99,"units":1}]})")["error"]["code"] == "UNKNOWN_RESOURCE");
}
