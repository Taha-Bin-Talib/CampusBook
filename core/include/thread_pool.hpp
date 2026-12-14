// Owner: M2 (task 1.2). Contract from AGENTS.md section 5.4: do not change signatures.
// M2 may add private members (queue, mutex, condition variables, threads).
#ifndef CAMPUSBOOK_THREAD_POOL_HPP
#define CAMPUSBOOK_THREAD_POOL_HPP

#include <cstddef>
#include <functional>

class ThreadPool {
 public:
  ThreadPool(size_t workers, size_t queueCapacity);
  ~ThreadPool();                             // calls shutdown()
  ThreadPool(const ThreadPool&) = delete;
  ThreadPool& operator=(const ThreadPool&) = delete;

  bool submit(std::function<void()> job);    // blocks while queue is full; false after shutdown
  void shutdown();                           // stop accepting, finish queued jobs, join threads
  size_t workerCount() const;

 private:
  // M2 adds private members here.
};

#endif  // CAMPUSBOOK_THREAD_POOL_HPP
