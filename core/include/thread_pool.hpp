#ifndef CAMPUSBOOK_THREAD_POOL_HPP
#define CAMPUSBOOK_THREAD_POOL_HPP

#include <condition_variable>
#include <cstddef>
#include <deque>
#include <functional>
#include <mutex>
#include <thread>
#include <vector>

class ThreadPool {
 public:
  ThreadPool(size_t workers, size_t queueCapacity);
  ~ThreadPool();                             // calls shutdown()
  bool submit(std::function<void()> job);    // blocks while queue is full; false after shutdown
  void shutdown();                           // stop accepting, finish queued jobs, join threads
  size_t workerCount() const;

  ThreadPool(const ThreadPool&) = delete;
  ThreadPool& operator=(const ThreadPool&) = delete;

 private:
  void workerLoop();

  size_t workers_;
  size_t capacity_;
  std::deque<std::function<void()>> queue_;
  mutable std::mutex mu_;
  std::condition_variable notEmpty_;   // workers wait here for a job
  std::condition_variable notFull_;    // submitters wait here for space
  bool stopping_ = false;
  std::vector<std::thread> threads_;
};

#endif
