// Owner: M1 (task 1.4). Tests for handleLine (protocol) and runServer (socket server).
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

#include "config.hpp"
#include "doctest.h"
#include "json.hpp"
#include "protocol.hpp"
#include "server.hpp"
#include "store.hpp"
#include "thread_pool.hpp"

using json = nlohmann::json;

namespace {

json call(Store& store, const std::string& line) { return json::parse(handleLine(line, store)); }

const char* kLoad =
    R"({"id":"L","op":"LOAD","resources":[{"id":1,"kind":"LAB","units":1,"restricted":false},)"
    R"({"id":2,"kind":"EQUIPMENT","units":5,"restricted":false}],"bookings":[]})";

std::string book(long bookingId, int resourceId, int units, int slotStart, int slotEnd) {
  return json{{"id", "b" + std::to_string(bookingId)}, {"op", "BOOK"}, {"bookingId", bookingId},
              {"groupId", "u1"}, {"slotStart", slotStart}, {"slotEnd", slotEnd},
              {"items", {{{"resourceId", resourceId}, {"units", units}}}}, {"waitlist", false}}
      .dump();
}

}  // namespace

TEST_CASE("protocol: PING echoes the id") {
  Store store(true);
  const json r = call(store, R"({"id":"abc","op":"PING"})");
  CHECK(r["id"] == "abc");
  CHECK(r["ok"] == true);
  CHECK(r["status"] == "PONG");
}

TEST_CASE("protocol: bad input gives errors, never a crash") {
  Store store(true);
  json r = call(store, "this is not json");
  CHECK(r["ok"] == false);
  CHECK(r["error"]["code"] == "BAD_REQUEST");
  CHECK(r["id"].is_null());

  CHECK(call(store, "[1,2,3]")["error"]["code"] == "BAD_REQUEST");
  CHECK(call(store, R"({"op":"PING"})")["error"]["code"] == "BAD_REQUEST");          // no id
  CHECK(call(store, R"({"id":"x"})")["error"]["code"] == "BAD_REQUEST");             // no op
  CHECK(call(store, R"({"id":"x","op":"DANCE"})")["error"]["code"] == "UNKNOWN_OP");

  call(store, kLoad);
  r = call(store, R"({"id":"x","op":"BOOK","bookingId":1,"groupId":"u","slotStart":"soon","slotEnd":3,"items":[],"waitlist":false})");
  CHECK(r["id"] == "x");
  CHECK(r["error"]["code"] == "BAD_REQUEST");
  CHECK(call(store, R"({"id":"x","op":"BOOK","bookingId":99999999999999999999,"groupId":"u","slotStart":1,"slotEnd":3,"items":[],"waitlist":false})")["error"]["code"] == "BAD_REQUEST");
  CHECK(call(store, R"({"id":"x","op":"QUERY","resourceId":1,"slotStart":0,"slotEnd":100000})")["error"]["code"] == "BAD_REQUEST");
  CHECK(call(store, R"({"id":"x","op":"LOAD","resources":[{"id":1,"kind":"ROOM","units":1,"restricted":false}],"bookings":[]})")["error"]["code"] == "BAD_REQUEST");
}

TEST_CASE("protocol: LOAD, BOOK, clash, QUERY, CANCEL, STATS") {
  Store store(true);
  json r = call(store, kLoad);
  CHECK(r["ok"] == true);
  CHECK(r["loaded"]["resources"] == 2);
  CHECK(r["loaded"]["bookings"] == 0);

  r = call(store, book(1, 1, 1, 100, 104));
  CHECK(r["status"] == "BOOKED");
  CHECK(r["bookingId"] == 1);

  r = call(store, book(2, 1, 1, 102, 103));  // overlaps booking 1 on the lab
  CHECK(r["ok"] == true);
  CHECK(r["status"] == "REFUSED");
  CHECK(r.contains("reason"));

  CHECK(call(store, book(3, 2, 3, 100, 102))["status"] == "BOOKED");
  r = call(store, R"({"id":"q","op":"QUERY","resourceId":2,"slotStart":99,"slotEnd":102})");
  REQUIRE(r["slots"].size() == 3);
  CHECK(r["slots"][0] == json({{"slot", 99}, {"free", 5}}));
  CHECK(r["slots"][1] == json({{"slot", 100}, {"free", 2}}));

  r = call(store, R"({"id":"c","op":"CANCEL","bookingId":1})");
  CHECK(r["status"] == "CANCELLED");
  CHECK(r["promoted"].is_array());
  CHECK(call(store, book(4, 1, 1, 102, 103))["status"] == "BOOKED");  // lab free again

  CHECK(call(store, R"({"id":"c2","op":"CANCEL","bookingId":777})")["error"]["code"] == "UNKNOWN_BOOKING");
  CHECK(call(store, R"({"id":"q2","op":"QUERY","resourceId":42,"slotStart":0,"slotEnd":1})")["error"]["code"] == "UNKNOWN_RESOURCE");

  setProtocolWorkerCount(4);
  r = call(store, R"({"id":"s","op":"STATS"})");
  CHECK(r["stats"]["booked"] == 3);
  CHECK(r["stats"]["refused"] == 1);
  CHECK(r["stats"]["requests"] == 4);
  CHECK(r["stats"]["workers"] == 4);

  // Bad booking input never becomes an INTERNAL error, whichever layer catches it.
  CHECK(call(store, book(51, 42, 1, 10, 11))["error"]["code"] != "INTERNAL");
  CHECK(call(store, book(52, 1, 0, 10, 11))["error"]["code"] != "INTERNAL");
}

TEST_CASE("protocol: LOAD restores existing bookings") {
  Store store(true);
  const json r = call(store,
      R"({"id":"L","op":"LOAD","resources":[{"id":1,"kind":"LAB","units":1,"restricted":true}],)"
      R"("bookings":[{"bookingId":7,"groupId":"u1","slotStart":10,"slotEnd":12,"items":[{"resourceId":1,"units":1}]}]})");
  CHECK(r["loaded"]["bookings"] == 1);
  CHECK(call(store, book(8, 1, 1, 11, 12))["status"] == "REFUSED");
  CHECK(call(store, R"({"id":"c","op":"CANCEL","bookingId":7})")["status"] == "CANCELLED");
}

TEST_CASE("protocol: concurrent BOOKs through handleLine never double-book") {
  Store store(true);
  call(store, kLoad);
  std::atomic<int> booked{0};
  std::vector<std::thread> threads;
  for (int t = 0; t < 50; ++t) {
    threads.emplace_back([&store, &booked, t] {
      if (call(store, book(1000 + t, 1, 1, 500, 501))["status"] == "BOOKED") ++booked;
    });
  }
  for (auto& th : threads) th.join();
  CHECK(booked.load() == 1);
}

// ---------------------------------------------------------------- server ----

namespace {

int connectTo(const std::string& path) {
  const int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  sockaddr_un addr{};
  addr.sun_family = AF_UNIX;
  std::strncpy(addr.sun_path, path.c_str(), sizeof addr.sun_path - 1);
  if (connect(fd, reinterpret_cast<sockaddr*>(&addr), sizeof addr) < 0) {
    close(fd);
    return -1;
  }
  return fd;
}

// Reads until `lines` newline-terminated replies have arrived.
std::string readLines(int fd, int lines) {
  std::string out;
  char buf[1024];
  while (static_cast<int>(std::count(out.begin(), out.end(), '\n')) < lines) {
    const ssize_t n = recv(fd, buf, sizeof buf, 0);
    if (n <= 0) break;
    out.append(buf, static_cast<std::size_t>(n));
  }
  return out;
}

bool exists(const std::string& path) {
  struct stat st {};
  return stat(path.c_str(), &st) == 0;
}

}  // namespace

TEST_CASE("server: serves requests over the socket and shuts down cleanly") {
  Config cfg;
  cfg.socketPath = "/tmp/campusbook-test-" + std::to_string(getpid()) + ".sock";
  Store store(true);
  ThreadPool pool(2, 16);

  int exitCode = -1;
  std::thread server([&] { exitCode = runServer(cfg, store, pool); });

  int fd = -1;
  for (int i = 0; i < 100 && fd < 0; ++i) {  // wait up to ~2 s for the listener
    fd = connectTo(cfg.socketPath);
    if (fd < 0) std::this_thread::sleep_for(std::chrono::milliseconds(20));
  }
  REQUIRE(fd >= 0);

  // Two requests in one write, then one request split across two writes.
  const std::string two = std::string(R"({"id":"a","op":"PING"})") + "\n" + kLoad + "\n";
  REQUIRE(send(fd, two.data(), two.size(), 0) == static_cast<ssize_t>(two.size()));
  std::string replies = readLines(fd, 2);
  CHECK(replies.find(R"("id":"a")") != std::string::npos);
  CHECK(replies.find(R"("loaded")") != std::string::npos);

  const std::string part1 = R"({"id":"sp","op")";
  const std::string part2 = std::string(R"(:"PING"})") + "\n";
  send(fd, part1.data(), part1.size(), 0);
  std::this_thread::sleep_for(std::chrono::milliseconds(50));
  send(fd, part2.data(), part2.size(), 0);
  replies = readLines(fd, 1);
  CHECK(replies.find(R"("id":"sp")") != std::string::npos);

  // An idle second client must not stop shutdown from finishing.
  const int idle = connectTo(cfg.socketPath);
  REQUIRE(idle >= 0);

  const auto started = std::chrono::steady_clock::now();
  requestServerStop();
  server.join();
  const auto took = std::chrono::steady_clock::now() - started;

  CHECK(exitCode == 0);
  CHECK(took < std::chrono::seconds(3));
  CHECK_FALSE(exists(cfg.socketPath));  // socket file removed on exit
  close(fd);
  close(idle);
}

TEST_CASE("server: refuses to delete a regular file at the socket path") {
  Config cfg;
  cfg.socketPath = "/tmp/campusbook-notasocket-" + std::to_string(getpid());
  FILE* f = std::fopen(cfg.socketPath.c_str(), "w");
  REQUIRE(f != nullptr);
  std::fclose(f);

  Store store(true);
  ThreadPool pool(1, 4);
  CHECK(runServer(cfg, store, pool) == 1);
  CHECK(exists(cfg.socketPath));  // still there
  std::remove(cfg.socketPath.c_str());
}
