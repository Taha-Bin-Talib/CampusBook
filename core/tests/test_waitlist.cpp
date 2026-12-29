// Owner: M1 work, done by Talha Irfan (task 3.4). Tests for the waitlist: a
// refused request with waitlist:true waits, and a cancellation books waiting
// requests that now fit, first come, first served, all or nothing.
#include <algorithm>
#include <atomic>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include "doctest.h"
#include "json.hpp"
#include "protocol.hpp"
#include "store.hpp"

namespace {

constexpr int kLab = 1;     // one lab, 1 unit
constexpr int kKits = 10;   // an equipment pool, 3 units

void loadBasic(Store& store) {
  store.load({{kLab, Kind::LAB, 1, false}, {kKits, Kind::EQUIPMENT, 3, false}}, {});
}

BookRequest req(long id, std::vector<Item> items, bool waitlist = true, int start = 20,
                int end = 22) {
  return {id, "u" + std::to_string(id), start, end, std::move(items), waitlist};
}

int freeAt(Store& store, int resourceId, int slot) {
  return store.query(resourceId, slot, slot + 1).front().free;
}

}  // namespace

TEST_CASE("waitlist: A books, B waits, A cancels, B is booked") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);

  const BookResult b = store.book(req(2, {{kLab, 1}}));
  CHECK(b.status == BookStatus::WAITLISTED);
  CHECK(store.stats().waitlisted == 1);
  CHECK(store.stats().refused == 0);  // waiting is not a refusal

  CHECK(store.cancel(1) == std::vector<long>{2});
  CHECK(freeAt(store, kLab, 20) == 0);  // the lab now belongs to B
  CHECK(store.stats().booked == 2);
  CHECK(store.cancel(2).empty());       // B is a normal booking now
  CHECK(freeAt(store, kLab, 20) == 1);
}

TEST_CASE("waitlist: three waiters are served first come, first served") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(11, {{kLab, 1}})).status == BookStatus::WAITLISTED);
  CHECK(store.book(req(12, {{kLab, 1}})).status == BookStatus::WAITLISTED);
  CHECK(store.book(req(13, {{kLab, 1}})).status == BookStatus::WAITLISTED);

  CHECK(store.cancel(1) == std::vector<long>{11});
  CHECK(store.cancel(11) == std::vector<long>{12});
  CHECK(store.cancel(12) == std::vector<long>{13});
  CHECK(store.cancel(13).empty());
  CHECK(freeAt(store, kLab, 20) == 1);
}

TEST_CASE("waitlist: a waiter that still does not fit is skipped, a later one that fits is booked") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kKits, 2}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kKits, 1}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(3, {{kKits, 3}})).status == BookStatus::WAITLISTED);  // needs all 3
  CHECK(store.book(req(4, {{kKits, 1}})).status == BookStatus::WAITLISTED);  // needs 1

  CHECK(store.cancel(2) == std::vector<long>{4});  // 1 unit freed: only #4 fits
  CHECK(freeAt(store, kKits, 20) == 0);
  CHECK(store.cancel(1).empty());                  // 2 free + 1 held by #4: #3 still waits
  CHECK(store.cancel(4) == std::vector<long>{3});  // now all 3 are free
  CHECK(freeAt(store, kKits, 20) == 0);
}

TEST_CASE("waitlist: promotion is all or nothing across lab and equipment") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kKits, 3}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(3, {{kLab, 1}, {kKits, 2}})).status == BookStatus::WAITLISTED);

  CHECK(store.cancel(1).empty());  // the lab is free, but the kits are not
  CHECK(freeAt(store, kLab, 20) == 1);
  CHECK(store.cancel(2) == std::vector<long>{3});
  CHECK(freeAt(store, kLab, 20) == 0);
  CHECK(freeAt(store, kKits, 20) == 1);
}

TEST_CASE("waitlist: only waiters whose time overlaps the freed time are tried") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false, 20, 22)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kLab, 1}}, false, 30, 32)).status == BookStatus::BOOKED);
  CHECK(store.book(req(3, {{kLab, 1}}, true, 30, 32)).status == BookStatus::WAITLISTED);

  CHECK(store.cancel(1).empty());                  // freed 20-22; #3 wants 30-32
  CHECK(store.cancel(2) == std::vector<long>{3});
}

TEST_CASE("waitlist: a waiter needing a slot range is booked only when every slot is free") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false, 20, 21)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kLab, 1}}, false, 21, 22)).status == BookStatus::BOOKED);
  CHECK(store.book(req(3, {{kLab, 1}}, true, 20, 22)).status == BookStatus::WAITLISTED);

  CHECK(store.cancel(1).empty());  // slot 21 is still taken
  CHECK(store.cancel(2) == std::vector<long>{3});
}

TEST_CASE("waitlist: cancelling a waiting request takes it out of the queue") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kLab, 1}})).status == BookStatus::WAITLISTED);
  CHECK(store.book(req(3, {{kLab, 1}})).status == BookStatus::WAITLISTED);

  CHECK(store.cancel(2).empty());                  // #2 leaves the queue
  CHECK_THROWS_AS(store.cancel(2), std::out_of_range);
  CHECK(store.cancel(1) == std::vector<long>{3});  // #3 is next
}

TEST_CASE("waitlist: when a request is refused instead of waiting") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);

  // Without waitlist:true the old refusal stays.
  const BookResult plain = store.book(req(2, {{kLab, 1}}, false));
  CHECK(plain.status == BookStatus::REFUSED);
  CHECK(plain.reason == "SLOT_TAKEN");

  // A booking id that is already waiting or booked is refused.
  CHECK(store.book(req(3, {{kLab, 1}})).status == BookStatus::WAITLISTED);
  CHECK(store.book(req(3, {{kLab, 1}})).reason == "DUPLICATE_BOOKING_ID");
  CHECK(store.book(req(1, {{kLab, 1}})).reason == "DUPLICATE_BOOKING_ID");

  // Asking past a claim is the group's mistake, so it never waits.
  CHECK(store.claim("u9", 20, 22, {{kKits, 1}}).status == BookStatus::BOOKED);
  BookRequest overClaim = req(9, {{kKits, 2}});
  CHECK(store.book(overClaim).reason == "EXCEEDS_CLAIM");

  // An invalid time range never waits either.
  CHECK(store.book(req(10, {{kLab, 1}}, true, 22, 20)).reason == "INVALID_RANGE");
}

TEST_CASE("waitlist: --no-locks mode does not wait (it has no guarantees)") {
  Store store(false);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);
  const BookResult r = store.book(req(2, {{kLab, 1}}));
  CHECK(r.status == BookStatus::REFUSED);
  CHECK(r.reason == "SLOT_TAKEN");
  CHECK(store.cancel(1).empty());
}

TEST_CASE("waitlist: LOAD clears the queues") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kLab, 1}}, false)).status == BookStatus::BOOKED);
  CHECK(store.book(req(2, {{kLab, 1}})).status == BookStatus::WAITLISTED);
  loadBasic(store);
  CHECK_THROWS_AS(store.cancel(2), std::out_of_range);
}

TEST_CASE("waitlist: concurrent waiters and cancellations never overbook") {
  Store store(true);
  loadBasic(store);
  CHECK(store.book(req(1, {{kKits, 3}}, false)).status == BookStatus::BOOKED);

  // 40 threads each ask for 1 kit and agree to wait. Then the holder cancels and
  // every thread that got a kit gives it back, which promotes the next waiters.
  constexpr int kThreads = 40;
  std::atomic<int> waited{0};
  std::vector<std::thread> threads;
  for (int i = 0; i < kThreads; ++i) {
    threads.emplace_back([&, i] {
      if (store.book(req(100 + i, {{kKits, 1}})).status == BookStatus::WAITLISTED) waited++;
    });
  }
  for (auto& t : threads) t.join();
  CHECK(waited.load() == kThreads);

  std::vector<long> granted = store.cancel(1);
  CHECK(granted.size() == 3);
  std::vector<long> done;
  while (!granted.empty()) {
    // Cancel the granted ones from several threads at once.
    std::vector<std::vector<long>> results(granted.size());
    std::vector<std::thread> cancellers;
    for (std::size_t i = 0; i < granted.size(); ++i) {
      cancellers.emplace_back([&, i] { results[i] = store.cancel(granted[i]); });
    }
    for (auto& t : cancellers) t.join();
    CHECK(freeAt(store, kKits, 20) >= 0);
    done.insert(done.end(), granted.begin(), granted.end());
    granted.clear();
    for (const auto& r : results) granted.insert(granted.end(), r.begin(), r.end());
  }
  std::sort(done.begin(), done.end());
  CHECK(done.size() == kThreads);  // every waiter was booked exactly once
  CHECK(std::unique(done.begin(), done.end()) == done.end());
  CHECK(freeAt(store, kKits, 20) == 3);
}

TEST_CASE("protocol: BOOK with waitlist:true and CANCEL with promoted ids") {
  using json = nlohmann::json;
  Store store(true);
  const auto call = [&store](const std::string& line) { return json::parse(handleLine(line, store)); };
  call(R"({"id":"L","op":"LOAD","resources":[{"id":1,"kind":"LAB","units":1,"restricted":false}],"bookings":[]})");

  CHECK(call(R"({"id":"a","op":"BOOK","bookingId":1,"groupId":"u1","slotStart":20,"slotEnd":22,"items":[{"resourceId":1,"units":1}],"waitlist":false})")["status"] == "BOOKED");
  const json waiting = call(R"({"id":"b","op":"BOOK","bookingId":2,"groupId":"u2","slotStart":20,"slotEnd":22,"items":[{"resourceId":1,"units":1}],"waitlist":true})");
  CHECK(waiting["status"] == "WAITLISTED");
  CHECK(waiting["bookingId"] == 2);

  const json cancelled = call(R"({"id":"c","op":"CANCEL","bookingId":1})");
  CHECK(cancelled["status"] == "CANCELLED");
  CHECK(cancelled["promoted"] == json::array({2}));
  CHECK(call(R"({"id":"s","op":"STATS"})")["stats"]["waitlisted"] == 1);
}
