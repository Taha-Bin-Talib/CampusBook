// Date and slot helpers for the calendar page. No React in here, so they are easy to test.
// The API sends times as ISO strings in UTC; people in Pakistan read them in PKT (UTC+5).
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Shift a UTC instant by +5 h, then read its UTC fields: that gives the Pakistan wall clock.
const shifted = (iso) => new Date(Date.parse(iso) + PKT_OFFSET_MS).toISOString();

/** Today's date in Pakistan as "YYYY-MM-DD". */
export function todayPkt(now = Date.now()) {
  return new Date(now + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" plus n days. */
export function addDays(dateStr, n) {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Pakistan date ("YYYY-MM-DD") of an ISO instant. */
export const pktDateKey = (iso) => shifted(iso).slice(0, 10);

/** Pakistan time ("HH:mm") of an ISO instant. */
export const pktTime = (iso) => shifted(iso).slice(11, 16);

/** 'past' (cannot be booked any more), 'booked' (no unit free) or 'free'. */
export function slotState(slot, now = Date.now()) {
  if (Date.parse(slot.start) <= now) return 'past';
  return slot.free > 0 ? 'free' : 'booked';
}

const shortDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
const longDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const rangeDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const asDate = (key) => new Date(`${key}T12:00:00Z`);

export const dayShortLabel = (key) => shortDay.format(asDate(key)); // "Mon 28"
export const dayLongLabel = (key) => longDay.format(asDate(key)); // "Monday 28 December"
export const weekRangeLabel = (from) =>
  `${rangeDay.format(asDate(from))} – ${rangeDay.format(asDate(addDays(from, 6)))}`; // "28 Dec – 3 Jan"

/**
 * Turns the API's flat slot list into a week grid.
 * Returns { days: ["2026-12-28", ...7], times: ["08:00", ...], cells: { "day|time": cell } }.
 */
export function buildWeek(from, slots, now = Date.now()) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const cells = {};
  const times = new Set();
  for (const s of slots) {
    const day = pktDateKey(s.start);
    const time = pktTime(s.start);
    times.add(time);
    cells[`${day}|${time}`] = {
      start: s.start,
      end: s.end,
      free: s.free,
      day,
      time,
      endTime: pktTime(s.end),
      state: slotState(s, now),
    };
  }
  return { days, times: [...times].sort(), cells };
}

/** The /book link for a free slot. The booking page reads these three query parameters. */
export function bookHref(resourceId, cell) {
  return `/book?resourceId=${resourceId}&start=${encodeURIComponent(cell.start)}&end=${encodeURIComponent(cell.end)}`;
}

/** Full sentence for screen readers. */
export function describeSlot(cell) {
  const what =
    cell.state === 'free'
      ? cell.free > 1
        ? `${cell.free} units free. Select to book`
        : 'free. Select to book'
      : cell.state === 'booked'
        ? 'booked'
        : 'in the past';
  return `${dayLongLabel(cell.day)}, ${cell.time} to ${cell.endTime}: ${what}`;
}
