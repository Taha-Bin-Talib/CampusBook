// Owner: M1 (task 1.4). Contract from AGENTS.md section 5.4: do not change signatures.
#ifndef CAMPUSBOOK_SERVER_HPP
#define CAMPUSBOOK_SERVER_HPP

struct Config;
class Store;
class ThreadPool;

// Returns the process exit code.
int runServer(const Config& cfg, Store& store, ThreadPool& pool);

// Addition (not part of the 5.4 contract): asks a running runServer() to stop,
// exactly as SIGINT/SIGTERM would. Used by tests; safe to call from any thread.
void requestServerStop();

#endif  // CAMPUSBOOK_SERVER_HPP
