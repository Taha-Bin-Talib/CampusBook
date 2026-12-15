// Owner: M1 (task 1.4). Unix domain socket server for bookingd.
//
// Main thread: accept loop. Each accepted client becomes one job on the
// thread pool; the job reads newline-delimited JSON requests and writes one
// reply per request until the client closes the connection.
#include "server.hpp"

#include <poll.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <sys/un.h>
#include <unistd.h>

#include <atomic>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <mutex>
#include <string>
#include <unordered_set>

#include "config.hpp"
#include "protocol.hpp"
#include "store.hpp"
#include "thread_pool.hpp"

namespace {

// Set by the signal handler (or requestServerStop), read by the accept loop and
// by workers. It must be an atomic, not a plain `volatile sig_atomic_t`: the
// signal can be delivered to any thread, so the write and the read can happen
// on different threads, and only an atomic makes that safe. A lock-free atomic
// is also allowed inside a signal handler (C++17 [support.signal]).
std::atomic<int> gStop{0};
static_assert(std::atomic<int>::is_always_lock_free, "signal handler needs a lock-free atomic");

constexpr int kPollMillis = 250;            // how often the accept loop rechecks gStop
constexpr int kClientIdleSeconds = 30;      // recv() gives up on a silent client
constexpr std::size_t kMaxLineBytes = 1 << 20;  // 1 MiB per request line

// Client sockets currently being served, so shutdown can wake their
// blocked recv() calls instead of waiting for the idle timeout.
std::mutex gClientsMutex;
std::unordered_set<int> gClients;

extern "C" void onStopSignal(int) { gStop.store(1); }

void logErrno(const char* what) {
  std::fprintf(stderr, "bookingd: %s: %s\n", what, std::strerror(errno));
}

// send() until every byte is written. MSG_NOSIGNAL: a client that has gone
// away gives EPIPE here instead of a SIGPIPE that would kill the process.
bool sendAll(int fd, const std::string& data) {
  std::size_t sent = 0;
  while (sent < data.size()) {
    const ssize_t n = send(fd, data.data() + sent, data.size() - sent, MSG_NOSIGNAL);
    if (n < 0) {
      if (errno == EINTR) continue;
      return false;  // EPIPE / ECONNRESET: client is gone
    }
    sent += static_cast<std::size_t>(n);
  }
  return true;
}

void forgetClient(int fd) {
  std::lock_guard<std::mutex> guard(gClientsMutex);
  gClients.erase(fd);
}

// One thread-pool job: serve one client connection until it closes.
void serveClient(int fd, Store& store, bool verbose) {
  std::string buffer;
  char chunk[4096];
  bool open = gStop.load() == 0;

  while (open) {
    const ssize_t n = recv(fd, chunk, sizeof chunk, 0);
    if (n == 0) break;  // client closed its end
    if (n < 0) {
      if (errno == EINTR) continue;
      if (errno != EAGAIN && errno != EWOULDBLOCK) logErrno("recv");
      break;  // EAGAIN here means the idle timeout (SO_RCVTIMEO) expired
    }
    buffer.append(chunk, static_cast<std::size_t>(n));

    // Answer every complete line in the buffer.
    std::size_t start = 0;
    for (std::size_t nl; (nl = buffer.find('\n', start)) != std::string::npos; start = nl + 1) {
      std::string line = buffer.substr(start, nl - start);
      if (!line.empty() && line.back() == '\r') line.pop_back();
      if (line.empty()) continue;
      const std::string reply = handleLine(line, store);
      if (verbose) std::fprintf(stderr, "bookingd: fd %d <- %s\n           -> %s\n", fd, line.c_str(), reply.c_str());
      if (!sendAll(fd, reply + "\n")) { open = false; break; }
    }
    buffer.erase(0, start);

    if (open && buffer.size() > kMaxLineBytes) {
      sendAll(fd, "{\"error\":{\"code\":\"BAD_REQUEST\",\"message\":\"line longer than 1 MiB\"},\"id\":null,\"ok\":false}\n");
      break;
    }
  }

  forgetClient(fd);
  if (close(fd) < 0) logErrno("close(client)");
}

// Creates, binds and listens on the socket. Returns the fd, or -1.
int openListener(const std::string& path) {
  sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  if (path.empty() || path.size() >= sizeof addr.sun_path) {
    std::fprintf(stderr, "bookingd: socket path is empty or longer than %zu bytes\n", sizeof addr.sun_path - 1);
    return -1;
  }
  std::memcpy(addr.sun_path, path.c_str(), path.size() + 1);

  // Remove a socket file left behind by a crashed run, but never delete a
  // regular file that happens to have the same name.
  struct stat st {};
  if (lstat(path.c_str(), &st) == 0) {
    if (!S_ISSOCK(st.st_mode)) {
      std::fprintf(stderr, "bookingd: %s exists and is not a socket; refusing to remove it\n", path.c_str());
      return -1;
    }
    if (unlink(path.c_str()) < 0) { logErrno("unlink(stale socket)"); return -1; }
  } else if (errno != ENOENT) {
    logErrno("lstat(socket path)");
    return -1;
  }

  const int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (fd < 0) { logErrno("socket"); return -1; }
  if (bind(fd, reinterpret_cast<sockaddr*>(&addr), sizeof addr) < 0) {
    logErrno("bind");
    close(fd);
    return -1;
  }
  // SOMAXCONN (not 128): the load test opens 500 connections at once, and a
  // full backlog makes a Unix-socket connect() fail instead of waiting.
  if (listen(fd, SOMAXCONN) < 0) {
    logErrno("listen");
    close(fd);
    unlink(path.c_str());
    return -1;
  }
  return fd;
}

bool installSignalHandlers() {
  struct sigaction sa {};
  sa.sa_handler = onStopSignal;
  sigemptyset(&sa.sa_mask);
  sa.sa_flags = 0;  // no SA_RESTART: a blocked poll()/accept() returns EINTR
  if (sigaction(SIGINT, &sa, nullptr) < 0) { logErrno("sigaction(SIGINT)"); return false; }
  if (sigaction(SIGTERM, &sa, nullptr) < 0) { logErrno("sigaction(SIGTERM)"); return false; }

  struct sigaction ignore {};
  ignore.sa_handler = SIG_IGN;
  sigemptyset(&ignore.sa_mask);
  if (sigaction(SIGPIPE, &ignore, nullptr) < 0) { logErrno("sigaction(SIGPIPE)"); return false; }
  return true;
}

}  // namespace

void requestServerStop() { gStop.store(1); }

int runServer(const Config& cfg, Store& store, ThreadPool& pool) {
  gStop.store(0);
  if (!installSignalHandlers()) return 1;

  const int listenFd = openListener(cfg.socketPath);
  if (listenFd < 0) return 1;

  std::fprintf(stderr, "bookingd: listening on %s with %zu workers%s (pid %d)\n",
               cfg.socketPath.c_str(), pool.workerCount(),
               cfg.locking ? "" : ", LOCKING OFF (--no-locks)", static_cast<int>(getpid()));

  int exitCode = 0;
  while (gStop.load() == 0) {
    // poll() with a timeout, not a bare accept(): a signal may be delivered to
    // a worker thread instead of this one, and then accept() would never see
    // EINTR. Re-checking gStop every 250 ms works whichever thread got it.
    pollfd pfd{listenFd, POLLIN, 0};
    const int ready = poll(&pfd, 1, kPollMillis);
    if (ready < 0) {
      if (errno == EINTR) continue;
      logErrno("poll");
      exitCode = 1;
      break;
    }
    if (ready == 0) continue;

    const int clientFd = accept4(listenFd, nullptr, nullptr, SOCK_CLOEXEC);
    if (clientFd < 0) {
      if (errno == EINTR || errno == ECONNABORTED || errno == EAGAIN) continue;
      logErrno("accept");
      if (errno == EMFILE || errno == ENFILE) usleep(100 * 1000);  // out of fds: back off briefly
      continue;
    }

    timeval idle{kClientIdleSeconds, 0};
    if (setsockopt(clientFd, SOL_SOCKET, SO_RCVTIMEO, &idle, sizeof idle) < 0) {
      logErrno("setsockopt(SO_RCVTIMEO)");
    }

    {
      std::lock_guard<std::mutex> guard(gClientsMutex);
      gClients.insert(clientFd);
    }
    const bool verbose = cfg.verbose;
    // submit() blocks while the pool's queue is full; that is the
    // back-pressure: we stop accepting until a worker frees up.
    if (!pool.submit([clientFd, &store, verbose] { serveClient(clientFd, store, verbose); })) {
      forgetClient(clientFd);
      close(clientFd);
    }
  }

  std::fprintf(stderr, "bookingd: shutting down\n");
  if (close(listenFd) < 0) logErrno("close(listener)");
  if (unlink(cfg.socketPath.c_str()) < 0 && errno != ENOENT) logErrno("unlink(socket)");

  // Wake workers blocked in recv() on idle clients so shutdown() can join them.
  {
    std::lock_guard<std::mutex> guard(gClientsMutex);
    for (int fd : gClients) shutdown(fd, SHUT_RDWR);
  }
  pool.shutdown();
  return exitCode;
}
