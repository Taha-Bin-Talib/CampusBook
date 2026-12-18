// Slot maths from AGENTS.md 5.1.
// A slot is 30 minutes. Slot index = 30-minute steps since 2026-01-01T00:00:00Z.
// A booking covers [slotStart, slotEnd): the end slot is exclusive.
// Bookable hours are 08:00 to 20:00 Pakistan time (UTC+5).

export const SLOT_MS = 30 * 60 * 1000;
export const EPOCH_MS = Date.parse('2026-01-01T00:00:00Z');
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** ISO 8601 string (or Date) -> slot index (integer). */
export function toSlot(iso) {
  const ms = iso instanceof Date ? iso.getTime() : Date.parse(iso);
  if (Number.isNaN(ms)) throw new TypeError(`invalid date: ${iso}`);
  return Math.floor((ms - EPOCH_MS) / SLOT_MS);
}

/** Slot index -> ISO 8601 UTC string for the start of that slot. */
export function fromSlot(n) {
  return new Date(EPOCH_MS + n * SLOT_MS).toISOString();
}

/** Start and end (ISO, UTC) of the bookable window 08:00-20:00 PKT for a "YYYY-MM-DD" date. */
export function bookableWindow(dateStr) {
  const midnightUtcOfThatDate = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(midnightUtcOfThatDate)) throw new TypeError(`invalid date: ${dateStr}`);
  const pktMidnight = midnightUtcOfThatDate - PKT_OFFSET_MS;   // 00:00 PKT in UTC ms
  return {
    start: new Date(pktMidnight + 8 * 60 * 60 * 1000).toISOString(),    // 08:00 PKT
    end: new Date(pktMidnight + 20 * 60 * 60 * 1000).toISOString(),     // 20:00 PKT
  };
}

/** Today's date in Pakistan time as "YYYY-MM-DD". */
export function todayPkt(now = Date.now()) {
  return new Date(now + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" plus n days -> "YYYY-MM-DD". */
export function addDays(dateStr, n) {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
