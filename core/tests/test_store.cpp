#include "store.hpp"

#include <atomic>
#include <iostream>
#include <stdexcept>
#include <thread>
#include <utility>
#include <vector>

#ifndef CAMPUSBOOK_NO_LOCKS_DEMO
#include "doctest.h"

namespace {
BookRequest request(long id, std::vector<Item> items, int start = 4,
                    int end = 5) {
  return {id, "group-" + std::to_string(id), start, end, std::move(items), false};
}
}  // namespace

TEST_CASE("one lab slot cannot be booked twice by concurrent threads") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}}, {});
  std::atomic<int> successes{0};
  std::vector<std::thread> threads;
  for (int i = 0; i < 50; ++i) {
    threads.emplace_back([&, i] {
      if (store.book(request(i + 1, {{1, 1}})).status == BookStatus::BOOKED)
        successes.fetch_add(1);
    });
  }
  for (auto& thread : threads) thread.join();
  CHECK(successes.load() == 1);
  CHECK(store.query(1, 4, 5).front().free == 0);
}

TEST_CASE("a pool grants exactly its available number of units") {
  Store store(true);
  store.load({{7, Kind::EQUIPMENT, 12, false}}, {});
  std::atomic<int> successes{0};
  std::vector<std::thread> threads;
  for (int i = 0; i < 50; ++i) {
    threads.emplace_back([&, i] {
      if (store.book(request(i + 1, {{7, 1}})).status == BookStatus::BOOKED)
        successes.fetch_add(1);
    });
  }
  for (auto& thread : threads) thread.join();
  CHECK(successes.load() == 12);
  CHECK(store.query(7, 4, 5).front().free == 0);
}

TEST_CASE("multi-resource booking is all-or-nothing") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}, {2, Kind::EQUIPMENT, 1, false}},
             {request(100, {{2, 1}})});
  const auto result = store.book(request(101, {{1, 1}, {2, 1}}));
  CHECK(result.status == BookStatus::REFUSED);
  CHECK(store.query(1, 4, 5).front().free == 1);
  CHECK(store.query(2, 4, 5).front().free == 0);
}

TEST_CASE("cancel releases every resource in the booking") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}, {2, Kind::EQUIPMENT, 3, false}}, {});
  CHECK(store.book(request(1, {{1, 1}, {2, 2}})).status == BookStatus::BOOKED);
  CHECK(store.query(1, 4, 5).front().free == 0);
  CHECK(store.query(2, 4, 5).front().free == 1);
  CHECK(store.cancel(1).empty());
  CHECK(store.query(1, 4, 5).front().free == 1);
  CHECK(store.query(2, 4, 5).front().free == 3);
  CHECK_THROWS_AS(store.cancel(1), std::out_of_range);
}

TEST_CASE("duplicate booking IDs do not leak reserved capacity") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}, {2, Kind::LAB, 1, false}}, {});
  CHECK(store.book(request(9, {{1, 1}})).status == BookStatus::BOOKED);
  const auto duplicate = store.book(request(9, {{2, 1}}));
  CHECK(duplicate.status == BookStatus::REFUSED);
  CHECK(duplicate.reason == "DUPLICATE_BOOKING_ID");
  CHECK(store.query(2, 4, 5).front().free == 1);
}

TEST_CASE("invalid requests and unsupported claim return clear refusals") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}}, {});
  CHECK(store.book(request(1, {{1, 1}}, 5, 5)).reason == "INVALID_RANGE");
  // Claims exist since task 2.4, but only for equipment pools, not labs.
  CHECK_THROWS_AS(store.claim("group", 4, 5, {{1, 1}}), std::invalid_argument);
  const Stats stats = store.stats();
  CHECK(stats.requests == 1);
  CHECK(stats.booked == 0);
  CHECK(stats.refused == 1);
}

TEST_CASE("query reports free units for each slot") {
  Store store(true);
  store.load({{1, Kind::EQUIPMENT, 4, false}}, {});
  CHECK(store.book(request(1, {{1, 2}}, 2, 4)).status == BookStatus::BOOKED);
  const auto slots = store.query(1, 1, 5);
  REQUIRE(slots.size() == 4);
  CHECK(slots[0].slot == 1);
  CHECK(slots[0].free == 4);
  CHECK(slots[1].free == 2);
  CHECK(slots[2].free == 2);
  CHECK(slots[3].free == 4);
}


TEST_CASE("refusal reasons follow the contract") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}, {2, Kind::EQUIPMENT, 3, false}}, {});
  CHECK(store.book(request(1, {{1, 1}})).status == BookStatus::BOOKED);
  CHECK(store.book(request(2, {{1, 1}})).reason == "SLOT_TAKEN");
  CHECK(store.book(request(3, {{2, 2}})).status == BookStatus::BOOKED);
  CHECK(store.book(request(4, {{2, 2}})).reason == "INSUFFICIENT_UNITS");
  CHECK(store.book(request(5, {{2, 4}}, 8, 9)).reason == "INSUFFICIENT_UNITS");  // more than the pool holds
}

TEST_CASE("bad booking input throws so the protocol can reply with an error") {
  Store store(true);
  store.load({{1, Kind::LAB, 1, false}}, {});
  CHECK_THROWS_AS(store.book(request(1, {{42, 1}})), std::out_of_range);    // UNKNOWN_RESOURCE
  CHECK_THROWS_AS(store.book(request(2, {{1, 0}})), std::invalid_argument); // BAD_REQUEST
  CHECK_THROWS_AS(store.book(request(3, {})), std::invalid_argument);       // BAD_REQUEST
  CHECK(store.query(1, 4, 5).front().free == 1);  // nothing was reserved
}

TEST_CASE("--no-locks mode races on the booking logic but never corrupts memory") {
  // Run under `make tsan`: the per-access locks mean ThreadSanitizer reports
  // no data race, while the check-then-book race still lets several win.
  Store store(false);
  store.load({{1, Kind::LAB, 1, false}}, {});
  std::atomic<int> successes{0};
  std::vector<std::thread> threads;
  for (int i = 0; i < 50; ++i) {
    threads.emplace_back([&, i] {
      if (store.book(request(i + 1, {{1, 1}})).status == BookStatus::BOOKED)
        successes.fetch_add(1);
    });
  }
  for (auto& thread : threads) thread.join();
  CHECK(successes.load() >= 1);  // usually more than 1: that is the demo
  MESSAGE("--no-locks: " << successes.load() << " of 50 threads booked the same lab slot");
  CHECK(store.stats().booked == successes.load());
}

#else

int main() {
  Store store(false);
  store.load({{1, Kind::LAB, 1, false}}, {});
  std::atomic<int> successes{0};
  std::vector<std::thread> threads;
  for (int i = 0; i < 50; ++i) {
    threads.emplace_back([&, i] {
      BookRequest req{i + 1, "demo", 4, 5, {{1, 1}}, false};
      if (store.book(req).status == BookStatus::BOOKED) successes.fetch_add(1);
    });
  }
  for (auto& thread : threads) thread.join();
  std::cout << "--no-locks demo: successful bookings = " << successes.load()
            << " (more than 1 demonstrates the race)\n";
  return successes.load() > 1 ? 0 : 1;
}

#endif  // CAMPUSBOOK_NO_LOCKS_DEMO
