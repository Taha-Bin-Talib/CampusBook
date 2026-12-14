#include "thread_pool.hpp"

#include <utility>

ThreadPool::ThreadPool(size_t workers, size_t queueCapacity)
    : workers_(workers), capacity_(queueCapacity == 0 ? 1 : queueCapacity) {
  threads_.reserve(workers);
  for (size_t i = 0; i < workers; ++i) {
    threads_.emplace_back([this] { workerLoop(); });
  }
}

ThreadPool::~ThreadPool() { shutdown(); }

bool ThreadPool::submit(std::function<void()> job) {
  std::unique_lock<std::mutex> lock(mu_);
  // Block (no busy waiting) until there is room, or until shutdown begins.
  notFull_.wait(lock, [this] { return stopping_ || queue_.size() < capacity_; });
  if (stopping_) return false;
  queue_.push_back(std::move(job));
  lock.unlock();
  notEmpty_.notify_one();
  return true;
}

void ThreadPool::shutdown() {
  {
    std::lock_guard<std::mutex> lock(mu_);
    stopping_ = true;
  }
  // Wake everyone: idle workers must notice the flag, blocked submitters must return false.
  notEmpty_.notify_all();
  notFull_.notify_all();

  // Move the threads out under the lock so a second shutdown() call (e.g. from the
  // destructor) finds nothing to join and is harmless.
  std::vector<std::thread> toJoin;
  {
    std::lock_guard<std::mutex> lock(mu_);
    toJoin.swap(threads_);
  }
  for (auto& t : toJoin) {
    if (t.joinable()) t.join();
  }
}

size_t ThreadPool::workerCount() const { return workers_; }

void ThreadPool::workerLoop() {
  for (;;) {
    std::function<void()> job;
    {
      std::unique_lock<std::mutex> lock(mu_);
      notEmpty_.wait(lock, [this] { return stopping_ || !queue_.empty(); });
      if (queue_.empty()) return;          // stopping_ and fully drained
      job = std::move(queue_.front());
      queue_.pop_front();
    }
    notFull_.notify_one();                 // a slot just opened up
    job();                                 // run outside the lock
  }
}
