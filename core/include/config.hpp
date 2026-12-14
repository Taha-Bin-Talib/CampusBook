// Owner: M4 (task 1.5). Contract from AGENTS.md section 5.4: do not change signatures.
#ifndef CAMPUSBOOK_CONFIG_HPP
#define CAMPUSBOOK_CONFIG_HPP

#include <string>

struct Config {
  std::string socketPath = "/tmp/campusbook.sock";
  int workers = 4;           // --workers N
  bool locking = true;       // --no-locks sets false
  bool verbose = false;      // --verbose
};

// Prints usage and exits(2) on bad args.
Config parseArgs(int argc, char** argv);

#endif  // CAMPUSBOOK_CONFIG_HPP
