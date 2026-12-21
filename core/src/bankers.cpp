// Owner: M1 (task 2.4). The Banker's algorithm safety check (Dijkstra).
//
// A state is SAFE if there is some order in which every process can get the
// rest of what it might still ask for (Need = Max - Allocation), finish, and
// hand back everything it holds. If no such order exists the state is UNSAFE:
// it is not deadlocked yet, but it could become deadlocked, so the store
// refuses any request that would lead there.
#include "bankers.hpp"

#include <cstddef>
#include <stdexcept>

bool isSafe(const std::vector<int>& available,
            const std::vector<std::vector<int>>& max,
            const std::vector<std::vector<int>>& allocation) {
  const std::size_t resources = available.size();
  const std::size_t processes = max.size();
  if (allocation.size() != processes) {
    throw std::invalid_argument("isSafe: max and allocation need one row per process");
  }
  for (std::size_t p = 0; p < processes; ++p) {
    if (max[p].size() != resources || allocation[p].size() != resources) {
      throw std::invalid_argument("isSafe: every row needs one column per resource type");
    }
    for (std::size_t r = 0; r < resources; ++r) {
      if (allocation[p][r] < 0 || allocation[p][r] > max[p][r]) {
        throw std::invalid_argument("isSafe: allocation must be between 0 and max");
      }
    }
  }
  for (int a : available) {
    if (a < 0) return false;  // more handed out than exists
  }

  // Work = Available; Finish[p] = false for every process.
  std::vector<int> work = available;
  std::vector<bool> finished(processes, false);
  std::size_t finishedCount = 0;

  // Repeatedly find an unfinished process whose whole Need fits in Work. It can
  // run to completion and release its Allocation, so add that to Work. Each
  // pass either finishes a process or proves none can finish.
  bool progress = true;
  while (progress && finishedCount < processes) {
    progress = false;
    for (std::size_t p = 0; p < processes; ++p) {
      if (finished[p]) continue;
      bool fits = true;
      for (std::size_t r = 0; r < resources && fits; ++r) {
        fits = (max[p][r] - allocation[p][r]) <= work[r];
      }
      if (fits) {
        for (std::size_t r = 0; r < resources; ++r) work[r] += allocation[p][r];
        finished[p] = true;
        ++finishedCount;
        progress = true;
      }
    }
  }
  return finishedCount == processes;
}
