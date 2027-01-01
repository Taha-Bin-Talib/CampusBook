// One date and time format for the whole app, always in Pakistan time.
const tz = 'Asia/Karachi';
const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
const dayYear = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });

/** "Mon 4 Jan" */
export const fmtDay = (iso) => day.format(new Date(iso));
/** "4 Jan 2027" */
export const fmtDate = (iso) => dayYear.format(new Date(iso));
/** "10:00" */
export const fmtTime = (iso) => time.format(new Date(iso));
/** "Mon 4 Jan, 10:00–12:00" */
export const fmtRange = (start, end) => `${fmtDay(start)}, ${fmtTime(start)}–${fmtTime(end)}`;
/** "4 Jan 2027, 18:40" */
export const fmtStamp = (iso) => (iso ? `${fmtDate(iso)}, ${fmtTime(iso)}` : '—');

/** "SST Lab 1, Projector × 2" */
export function fmtItems(items = []) {
  return items.map((i) => (i.units > 1 ? `${i.resourceName} × ${i.units}` : i.resourceName)).join(', ');
}
