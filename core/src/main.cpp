// Owner: M1 (task 1.4). bookingd entry point: parseArgs -> Store -> ThreadPool -> runServer.
#include <cstdio>
#include <exception>

#include "config.hpp"
#include "protocol.hpp"
#include "server.hpp"
#include "store.hpp"
#include "thread_pool.hpp"

namespace {
// Connections waiting for a free worker. When the queue is full the accept
// loop blocks in submit(), and further clients wait in the kernel's listen backlog.
constexpr std::size_t kQueueCapacity = 1024;
}  // namespace

int main(int argc, char** argv) {
  const Config cfg = parseArgs(argc, argv);  // exits with usage on bad arguments
  try {
    Store store(cfg.locking);
    ThreadPool pool(static_cast<std::size_t>(cfg.workers), kQueueCapacity);
    setProtocolWorkerCount(pool.workerCount());
    return runServer(cfg, store, pool);
  } catch (const std::exception& e) {
    std::fprintf(stderr, "bookingd: fatal: %s\n", e.what());
    return 1;
  }
}
