// Owner: M1 (task 1.4). Contract from AGENTS.md section 5.4: do not change signatures.
#ifndef CAMPUSBOOK_SERVER_HPP
#define CAMPUSBOOK_SERVER_HPP

struct Config;
class Store;
class ThreadPool;

// Returns the process exit code.
int runServer(const Config& cfg, Store& store, ThreadPool& pool);

#endif  // CAMPUSBOOK_SERVER_HPP
