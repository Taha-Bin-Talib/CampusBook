// Owner: M1 (task 2.4). Contract from AGENTS.md section 5.4: do not change signatures.
// Pure function, no locking inside.
#ifndef CAMPUSBOOK_BANKERS_HPP
#define CAMPUSBOOK_BANKERS_HPP

#include <vector>

bool isSafe(const std::vector<int>& available,
            const std::vector<std::vector<int>>& max,
            const std::vector<std::vector<int>>& allocation);

#endif  // CAMPUSBOOK_BANKERS_HPP
