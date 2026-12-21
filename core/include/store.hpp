// Owner: M3 (task 1.3); M1 adds Banker's and waitlist in Sprints 2-3.
// Contract from AGENTS.md section 5.4: do not change signatures.
#ifndef CAMPUSBOOK_STORE_HPP
#define CAMPUSBOOK_STORE_HPP

#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

enum class Kind { LAB, EQUIPMENT };

struct Resource { int id; Kind kind; int units; bool restricted; };
struct Item { int resourceId; int units; };
struct BookRequest {
  long bookingId;
  std::string groupId;
  int slotStart;
  int slotEnd;                 // exclusive
  std::vector<Item> items;
  bool waitlist;
};

enum class BookStatus { BOOKED, REFUSED, WAITLISTED };
struct BookResult { BookStatus status; std::string reason; };
struct SlotFree { int slot; int free; };
struct Stats { long booked, refused, waitlisted, requests; };

class Store {
 public:
  explicit Store(bool locking);
  Store(const Store&) = delete;
  Store& operator=(const Store&) = delete;

  void load(const std::vector<Resource>& resources,
            const std::vector<BookRequest>& existing);   // replaces all state
  BookResult book(const BookRequest& req);
  std::vector<long> cancel(long bookingId);              // returns promoted booking ids; throws if unknown
  BookResult claim(const std::string& groupId, int slotStart, int slotEnd,
                   const std::vector<Item>& max);
  std::vector<SlotFree> query(int resourceId, int slotStart, int slotEnd);
  Stats stats() const;

 private:
  struct ResourceState {
    explicit ResourceState(const Resource& value) : resource(value) {}
    Resource resource;
    mutable std::mutex mutex;
    std::unordered_map<int, int> used;  // slot -> units in use
    // Banker's (task 2.4), equipment pools only: slot -> group -> units that group holds.
    // Guarded by this resource's mutex, like `used`.
    std::unordered_map<int, std::unordered_map<std::string, int>> held;
  };

  // ---- Banker's algorithm (task 2.4, M1) ----
  // Locks to take for a request: its own resources, plus EVERY equipment pool if
  // it touches equipment (the safety check needs all pools at once). Always in
  // ascending resource id order, so the deadlock-prevention argument still holds.
  std::vector<ResourceState*> lockSet(const std::vector<Item>& items) const;
  // "" if granting `items` to `groupId` for [slotStart, slotEnd) keeps every slot
  // safe; otherwise the refusal reason. Caller must hold every equipment lock.
  std::string bankersCheck(const std::string& groupId, int slotStart, int slotEnd,
                           const std::vector<Item>& items) const;

  std::vector<int> equipmentIds_;  // sorted; the Banker's resource types
  // slot -> group -> resource id -> declared maximum (Banker's Max).
  // Read or written ONLY while holding every equipment pool's mutex.
  std::unordered_map<int, std::unordered_map<std::string, std::unordered_map<int, int>>> claims_;

  std::unordered_map<int, std::unique_ptr<ResourceState>> resources_;
  std::unordered_map<long, BookRequest> bookings_;
  mutable std::mutex bookingsMutex_;   // protects records only; never held during resource work
  std::atomic<long> booked_{0};
  std::atomic<long> refused_{0};
  std::atomic<long> waitlisted_{0};
  std::atomic<long> requests_{0};
  bool locking_;
};

#endif  // CAMPUSBOOK_STORE_HPP
