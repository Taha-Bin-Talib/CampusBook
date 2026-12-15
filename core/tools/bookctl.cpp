// Owner: M1 (task 1.4). bookctl: terminal client for bookingd.
//
//   bookctl [--socket PATH] < samples/basic.jsonl   send each line, print each reply
//   bookctl [--socket PATH]                         interactive: type one JSON request per line
//
// Uses one connection for the whole session, so requests are answered in order.
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#include <cerrno>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <string>

namespace {

void usage() {
  std::fprintf(stderr,
               "Usage: bookctl [--socket PATH]\n"
               "Reads JSON requests from stdin, one per line, and prints each reply.\n"
               "Default socket: /tmp/campusbook.sock\n");
}

bool sendAll(int fd, const std::string& data) {
  std::size_t sent = 0;
  while (sent < data.size()) {
    const ssize_t n = send(fd, data.data() + sent, data.size() - sent, MSG_NOSIGNAL);
    if (n < 0) {
      if (errno == EINTR) continue;
      return false;
    }
    sent += static_cast<std::size_t>(n);
  }
  return true;
}

// Reads one reply line. Returns false if the daemon closed the connection.
bool readLine(int fd, std::string& pending, std::string& line) {
  char chunk[4096];
  for (;;) {
    const std::size_t nl = pending.find('\n');
    if (nl != std::string::npos) {
      line = pending.substr(0, nl);
      pending.erase(0, nl + 1);
      return true;
    }
    const ssize_t n = recv(fd, chunk, sizeof chunk, 0);
    if (n == 0) return false;
    if (n < 0) {
      if (errno == EINTR) continue;
      std::fprintf(stderr, "bookctl: recv: %s\n", std::strerror(errno));
      return false;
    }
    pending.append(chunk, static_cast<std::size_t>(n));
  }
}

}  // namespace

int main(int argc, char** argv) {
  std::string path = "/tmp/campusbook.sock";
  for (int i = 1; i < argc; ++i) {
    const std::string arg = argv[i];
    if (arg == "--socket" && i + 1 < argc) {
      path = argv[++i];
    } else if (arg == "--help") {
      usage();
      return 0;
    } else {
      usage();
      return 2;
    }
  }

  sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  if (path.size() >= sizeof addr.sun_path) {
    std::fprintf(stderr, "bookctl: socket path too long\n");
    return 2;
  }
  std::memcpy(addr.sun_path, path.c_str(), path.size() + 1);

  const int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (fd < 0) {
    std::fprintf(stderr, "bookctl: socket: %s\n", std::strerror(errno));
    return 1;
  }
  if (connect(fd, reinterpret_cast<sockaddr*>(&addr), sizeof addr) < 0) {
    std::fprintf(stderr, "bookctl: cannot connect to %s: %s (is bookingd running?)\n", path.c_str(), std::strerror(errno));
    close(fd);
    return 1;
  }

  const bool interactive = isatty(STDIN_FILENO);
  if (interactive) std::fprintf(stderr, "Connected to %s. One JSON request per line; Ctrl+D to quit.\n", path.c_str());

  std::string request, pending, reply;
  int exitCode = 0;
  while (true) {
    if (interactive) std::fprintf(stderr, "> ");
    if (!std::getline(std::cin, request)) break;
    if (!request.empty() && request.back() == '\r') request.pop_back();
    if (request.find_first_not_of(" \t") == std::string::npos) continue;  // skip blank lines
    if (request[request.find_first_not_of(" \t")] == '#') continue;     // skip comments in sample files

    if (!sendAll(fd, request + "\n") || !readLine(fd, pending, reply)) {
      std::fprintf(stderr, "bookctl: connection closed by bookingd\n");
      exitCode = 1;
      break;
    }
    if (!interactive) std::cout << "> " << request << "\n";
    std::cout << reply << std::endl;
  }

  if (close(fd) < 0) std::fprintf(stderr, "bookctl: close: %s\n", std::strerror(errno));
  return exitCode;
}
