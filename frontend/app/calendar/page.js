'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import Loading from '@/components/Loading';
import { errorMessage } from '@/lib/api';
import { clearSession, requireAuth } from '@/lib/auth';
import {
  addDays,
  bookHref,
  buildWeek,
  dayLongLabel,
  dayShortLabel,
  describeSlot,
  todayPkt,
  weekRangeLabel,
} from '@/lib/calendar';
import { useApiData } from '@/lib/useApiData';
import { useSession } from '@/lib/useSession';

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
const cellBase = 'flex min-h-11 w-full items-center justify-center gap-1 rounded-md px-2 py-2 text-sm font-semibold';

// Free, booked and past differ by words and symbols as well as by colour and border style.
function SlotCell({ cell, resourceId }) {
  const label = describeSlot(cell);
  if (cell.state === 'free') {
    return (
      <Link
        href={bookHref(resourceId, cell)}
        aria-label={label}
        className={`${cellBase} border-2 border-green-700 bg-green-50 text-green-900 hover:bg-green-100 ${focusRing}`}
      >
        <span aria-hidden="true">✓</span> {cell.free > 1 ? `${cell.free} free` : 'Free'}
      </Link>
    );
  }
  if (cell.state === 'booked') {
    return (
      <span aria-label={label} className={`${cellBase} border-2 border-dashed border-slate-500 bg-slate-200 text-slate-800`}>
        <span aria-hidden="true">✕</span> Booked
      </span>
    );
  }
  return (
    <span aria-label={label} className={`${cellBase} border border-slate-200 bg-slate-50 font-normal text-slate-600`}>
      Past
    </span>
  );
}

// "Now" for the Past/Free decision, refreshed once a minute.
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export default function CalendarPage() {
  const router = useRouter();
  const { token } = useSession();
  const now = useNow();
  const today = todayPkt(now);

  const [chosenId, setChosenId] = useState(null);
  const [weekOffset, setWeekOffset] = useState(0); // 0 = this week, 1 = next (bookings open 14 days ahead)
  const [selectedDay, setSelectedDay] = useState(null);
  const [resourcesReload, setResourcesReload] = useState(0);
  const [slotsReload, setSlotsReload] = useState(0);

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  const resources = useApiData(token ? '/api/resources' : null, resourcesReload);
  const resourceList = resources.data ? resources.data.resources : null;
  const activeId = chosenId ?? (resourceList && resourceList.length ? resourceList[0].id : null);
  const from = addDays(today, weekOffset * 7);
  const slots = useApiData(
    token && activeId ? `/api/resources/${activeId}/availability?from=${from}&days=7` : null,
    slotsReload,
  );

  // An expired or invalid token: forget it and go to the login page.
  const authFailed = [resources.error, slots.error].some((e) => e && e.status === 401);
  useEffect(() => {
    if (authFailed) {
      clearSession();
      router.replace('/login');
    }
  }, [authFailed, router]);

  const week = useMemo(
    () => (slots.data ? buildWeek(from, slots.data.slots, now) : null),
    [slots.data, from, now],
  );

  if (!token || authFailed) return <Loading label="Checking your session…" />;

  let body;
  if (resources.loading) {
    body = <Loading label="Loading resources…" />;
  } else if (resources.error) {
    body = (
      <ErrorState
        title="Could not load the resources"
        message={errorMessage(resources.error)}
        onRetry={() => setResourcesReload((n) => n + 1)}
      />
    );
  } else if (!resourceList || resourceList.length === 0) {
    body = (
      <EmptyState
        title="No labs or equipment yet"
        message="Nothing can be booked until an admin adds a lab or equipment."
      />
    );
  } else {
    const active = resourceList.find((r) => r.id === activeId) || resourceList[0];
    const activeDay = week && week.days.includes(selectedDay) ? selectedDay : week && week.days[0];

    let grid;
    if (slots.loading || !slots.data) {
      grid = slots.error ? (
        <ErrorState
          title="Could not load availability"
          message={errorMessage(slots.error)}
          onRetry={() => setSlotsReload((n) => n + 1)}
        />
      ) : (
        <Loading label="Loading availability…" />
      );
    } else if (week.times.length === 0) {
      grid = (
        <EmptyState
          title="No bookable slots this week"
          message="There are no 30-minute slots to show for this week. Try another week."
        />
      );
    } else {
      grid = (
        <>
          {/* Phone: one day at a time. */}
          <div className="md:hidden">
            <div className="flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Choose a day">
              {week.days.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={d === activeDay}
                  onClick={() => setSelectedDay(d)}
                  className={`min-h-11 shrink-0 rounded-md border px-3 py-2 text-sm font-medium ${focusRing} ${
                    d === activeDay
                      ? 'border-indigo-700 bg-indigo-700 text-white'
                      : 'border-slate-300 bg-white text-slate-900'
                  }`}
                >
                  {dayShortLabel(d)}
                </button>
              ))}
            </div>
            <h2 className="mt-3 text-lg font-semibold">{dayLongLabel(activeDay)}</h2>
            <ul className="mt-2 space-y-2">
              {week.times.map((t) => {
                const cell = week.cells[`${activeDay}|${t}`];
                return (
                  <li key={t} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 text-sm tabular-nums text-slate-700">
                      {t}–{cell ? cell.endTime : ''}
                    </span>
                    <div className="flex-1">
                      {cell ? <SlotCell cell={cell} resourceId={active.id} /> : <span className="text-slate-600">Not offered</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Tablet and desktop: the whole week. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] border-separate border-spacing-1 text-center">
              <caption className="sr-only">
                Availability of {active.name} for {weekRangeLabel(from)}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-16 text-sm font-medium text-slate-700">
                    Time
                  </th>
                  {week.days.map((d) => (
                    <th key={d} scope="col" className="text-sm font-semibold text-slate-900">
                      {dayShortLabel(d)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {week.times.map((t) => (
                  <tr key={t}>
                    <th scope="row" className="pr-1 text-right text-sm font-medium tabular-nums text-slate-700">
                      {t}
                    </th>
                    {week.days.map((d) => {
                      const cell = week.cells[`${d}|${t}`];
                      return (
                        <td key={d}>
                          {cell ? <SlotCell cell={cell} resourceId={active.id} /> : <span className="text-slate-500">–</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      );
    }

    body = (
      <>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <label htmlFor="resource-select" className="block text-sm font-medium text-slate-800">
              Lab or equipment
            </label>
            <select
              id="resource-select"
              value={active.id}
              onChange={(e) => setChosenId(Number(e.target.value))}
              className={`mt-1 min-h-11 w-full rounded-md border border-slate-400 bg-white px-3 py-2 sm:w-72 ${focusRing}`}
            >
              {resourceList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.kind === 'LAB' ? 'lab' : 'equipment'})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <span
              className="order-first col-span-2 text-center font-medium tabular-nums sm:order-none sm:col-span-1 sm:min-w-28"
              aria-live="polite"
            >
              {weekRangeLabel(from)}
            </span>
            <button
              type="button"
              disabled={weekOffset === 0}
              onClick={() => setWeekOffset(0)}
              className={`min-h-11 rounded-md border border-slate-400 bg-white px-3 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:order-first ${focusRing}`}
            >
              ← This week
            </button>
            <button
              type="button"
              disabled={weekOffset >= 1}
              onClick={() => setWeekOffset(1)}
              className={`min-h-11 rounded-md border border-slate-400 bg-white px-3 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
            >
              Next week →
            </button>
          </div>
        </div>

        <p className="mt-3 text-sm text-slate-700">
          Times are Pakistan time. Bookings open up to 14 days ahead. Key:{' '}
          <span className="font-semibold text-green-900">✓ Free</span>,{' '}
          <span className="font-semibold text-slate-800">✕ Booked</span>,{' '}
          <span className="text-slate-600">Past</span>.
        </p>

        <div className="mt-4">{grid}</div>
      </>
    );
  }

  return (
    <section>
      <h1 className="mb-4 text-2xl font-bold text-slate-900">Calendar</h1>
      {body}
    </section>
  );
}
