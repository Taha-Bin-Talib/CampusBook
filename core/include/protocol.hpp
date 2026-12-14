// Owner: M1 (task 1.4). Contract from AGENTS.md section 5.4: do not change signatures.
#ifndef CAMPUSBOOK_PROTOCOL_HPP
#define CAMPUSBOOK_PROTOCOL_HPP

#include <string>

class Store;

// One JSON request line in, one JSON response line out (no trailing newline).
std::string handleLine(const std::string& line, Store& store);

#endif  // CAMPUSBOOK_PROTOCOL_HPP
