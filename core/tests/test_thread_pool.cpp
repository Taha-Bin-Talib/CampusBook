#include <atomic>
#include <chrono>
#include <future>
#include <thread>

#include "doctest.h"
#include "thread_pool.hpp"

using namespace std::chrono_literals;

TEST_CASE("pool runs 10,000 jobs exactly once each") {
  std::atomic<int> counter{0};
  {
    ThreadPool pool(4, 64);
    CHECK(pool.workerCount() == 4);
    for (int i = 0; i < 10000; ++i) {
      REQUIRE(pool.submit([&counter] { counter.fetch_add(1); }));
    }
    pool.shutdown();  // drains the queue before returning
  }
  CHECK(counter.load() == 10000);
}

TEST_CASE("submit blocks while the queue is full") {
  ThreadPool pool(1, 1);
  std::atomic<bool> started{false};
  std::promise<void> gate;
  std::shared_future<void> gateFuture = gate.get_future().share();

  // Job 1 occupies the only worker until we open the gate.
  REQUIRE(pool.submit([&started, gateFuture] {
    started = true;
    gateFuture.wait();
  }));
  while (!started) std::this_thread::sleep_for(1ms);

  // Job 2 fills the queue (capacity 1).
  REQUIRE(pool.submit([] {}));

  // Job 3 must block, because the queue is full and the worker is busy.
  std::atomic<bool> thirdReturned{false};
  std::atomic<bool> thirdResult{false};
  std::thread submitter([&] {
    thirdResult = pool.submit([] {});
    thirdReturned = true;
  });

  std::this_thread::sleep_for(150ms);
  CHECK_FALSE(thirdReturned.load());   // still blocked

  gate.set_value();                    // worker finishes job 1, takes job 2, space opens
  submitter.join();
  CHECK(thirdReturned.load());
  CHECK(thirdResult.load());           // it was accepted, not rejected
  pool.shutdown();
}

TEST_CASE("shutdown returns, finishes queued jobs, and submit then returns false") {
  std::atomic<int> done{0};
  ThreadPool pool(2, 100);
  for (int i = 0; i < 50; ++i) {
    REQUIRE(pool.submit([&done] {
      std::this_thread::sleep_for(1ms);
      done.fetch_add(1);
    }));
  }
  pool.shutdown();
  CHECK(done.load() == 50);                    // queued work was not dropped
  CHECK_FALSE(pool.submit([] {}));             // refused after shutdown
  pool.shutdown();                             // calling twice is harmless
}

TEST_CASE("destructor shuts the pool down") {
  std::atomic<int> done{0};
  {
    ThreadPool pool(3, 10);
    for (int i = 0; i < 30; ++i) REQUIRE(pool.submit([&done] { done.fetch_add(1); }));
  }
  CHECK(done.load() == 30);
}

TEST_CASE("blocked submitter is released with false when shutdown starts") {
  ThreadPool pool(1, 1);
  std::atomic<bool> started{false};
  std::promise<void> gate;
  std::shared_future<void> gateFuture = gate.get_future().share();
  REQUIRE(pool.submit([&started, gateFuture] { started = true; gateFuture.wait(); }));
  while (!started) std::this_thread::sleep_for(1ms);
  REQUIRE(pool.submit([] {}));

  std::atomic<int> result{-1};
  std::thread submitter([&] { result = pool.submit([] {}) ? 1 : 0; });
  std::this_thread::sleep_for(100ms);
  CHECK(result.load() == -1);                  // blocked

  std::thread closer([&] { pool.shutdown(); });
  std::this_thread::sleep_for(100ms);
  gate.set_value();                            // let the worker finish so shutdown can join
  closer.join();
  submitter.join();
  CHECK(result.load() == 0);
}
