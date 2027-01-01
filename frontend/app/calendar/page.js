'use client';
// Calendar (task 3.1, restyled): one resource's week, drawn like a printed
// timetable. Free slots are quiet and open the booking form, taken slots are
// hatched, your own bookings are in the accent, and an orange line marks "now".
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import PageHeader from '@/components/PageHeader';
import PillTabs from '@/components/ui/PillTabs';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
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

const HOLDING = new Set(['BOOKED', 'PENDING']);

// "Now" for the Past/Free decision and the now line, refreshed every 30 s.
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// Which of my bookings covers this slot of this resource, if any.
function mineAt(mine, resourceId, cell) {
  if (!mine) return null;
  const s = Date.parse(cell.start);
  return (
    mine.find(
      (b) =>
        (HOLDING.has(b.status) || b.status === 'WAITLISTED') &&
        b.items.some((i) => i.resourceId === resourceId) &&
        Date.parse(b.start) <= s &&
        s < Date.parse(b.end),
    ) || null
  );
}

function NowLine({ cell, now }) {
  const s = Date.parse(cell.start);
  const e = Date.parse(cell.end);
  if (now < s || now >= e) return null;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-accent"
      style={{ top: `${((now - s) / (e - s)) * 100}%` }}
    >
      <span className="absolute -left-1 -top-[3px] size-2 rounded-full bg-accent" />
    </span>
  );
}

function Slot({ cell, resourceId, mine, now, isLab }) {
  const label = describeSlot(cell);
  const box = 'relative flex h-8 w-full items-center justify-center rounded-md text-xs';

  if (mine) {
    const waiting = mine.status === 'WAITLISTED';
    return (
      <Link
        href="/my-bookings"
        aria-label={`${dayLongLabel(cell.day)}, ${cell.time} to ${cell.endTime}: your booking${waiting ? ' (waitlisted)' : ''}`}
        className={`${box} border-l-2 border-accent bg-accent-soft font-medium text-accent-ink transition-colors hover:bg-[#fbe3d3]`}
      >
        {waiting ? 'Waiting' : 'Yours'}
        <NowLine cell={cell} now={now} />
      </Link>
    );
  }
  if (cell.state === 'free') {
    return (
      <Link
        href={bookHref(resourceId, cell)}
        aria-label={label}
        className={`${box} group border border-line bg-surface text-ink-3 transition-[border-color,background-color,color] duration-[var(--dur-fast)] hover:border-accent hover:bg-accent-soft hover:text-accent-ink`}
      >
        <span className="tabular-nums group-hover:hidden group-focus-visible:hidden">{isLab ? 'Free' : `${cell.free} free`}</span>
        <span className="hidden font-medium group-hover:inline group-focus-visible:inline">Book</span>
        <NowLine cell={cell} now={now} />
      </Link>
    );
  }
  if (cell.state === 'booked') {
    return (
      <span aria-label={label} className={`${box} hatch border border-line bg-sunken font-medium text-ink-2`}>
        Taken
        <NowLine cell={cell} now={now} />
      </span>
    );
  }
  return (
    <span aria-label={label} className={`${box} bg-canvas`}>
      <NowLine cell={cell} now={now} />
    </span>
  );
}

function Legend({ isLab }) {
  const item = 'inline-flex items-center gap-2';
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-2" aria-label="Key">
      <li className={item}>
        <span aria-hidden="true" className="h-3 w-5 rounded-sm border border-line bg-surface" />
        {isLab ? 'Free' : 'Units free'}
      </li>
      <li className={item}>
        <span aria-hidden="true" className="hatch h-3 w-5 rounded-sm border border-line bg-sunken" />
        Taken
      </li>
      <li className={item}>
        <span aria-hidden="true" className="h-3 w-5 rounded-sm border-l-2 border-accent bg-accent-soft" />
        Yours
      </li>
      <li className={item}>
        <span aria-hidden="true" className="h-0.5 w-5 bg-accent" />
        Now
      </li>
    </ul>
  );
}

function GridSkeleton() {
  return (
    <div className="space-y-2 p-4">
      <div className="grid grid-cols-[56px_repeat(7,1fr)] gap-1.5">
        <span />
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="mx-auto h-4 w-12" />
        ))}
      </div>
      {Array.from({ length: 12 }, (_, r) => (
        <div key={r} className="grid grid-cols-[56px_repeat(7,1fr)] gap-1.5">
          <Skeleton className="h-4 w-10 self-center" />
          {Array.from({ length: 7 }, (_, c) => (
            <Skeleton key={c} className="h-8" />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function CalendarPage() {
  const router = useRouter();
  const { token } = useSession();
  const now = useNow();
  const today = todayPkt(now);

  const [kind, setKind] = useState('LAB');
  const [chosenId, setChosenId] = useState(null);
  const [weekOffset, setWeekOffset] = useState(0); // 0 = this week, 1 = next (bookings open 14 days ahead)
  const [selectedDay, setSelectedDay] = useState(null);
  const [resourcesReload, setResourcesReload] = useState(0);
  const [slotsReload, setSlotsReload] = useState(0);

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  const resources = useApiData(token ? '/api/resources' : null, resourcesReload);
  const mine = useApiData(token ? '/api/bookings/mine' : null);
  const resourceList = resources.data ? resources.data.resources : null;
  const ofKind = resourceList ? resourceList.filter((r) => r.kind === kind) : [];
  const active = ofKind.find((r) => r.id === chosenId) || ofKind[0] || null;
  const from = addDays(today, weekOffset * 7);
  const slots = useApiData(
    token && active ? `/api/resources/${active.id}/availability?from=${from}&days=7` : null,
    slotsReload,
  );

  // An expired or invalid token: forget it and go to the login page.
  const authFailed = [resources.error, slots.error].some((e) => e && e.status === 401);
  useEffect(() => {
    if (authFailed) {
      clearSession();
      router.replace('/login?next=%2Fcalendar');
    }
  }, [authFailed, router]);

  const week = slots.data ? buildWeek(from, slots.data.slots, now) : null;
  const myBookings = mine.data ? mine.data.bookings : null;

  if (!token || authFailed) return null;

  const counts = resourceList
    ? { LAB: resourceList.filter((r) => r.kind === 'LAB').length, EQUIPMENT: resourceList.filter((r) => r.kind === 'EQUIPMENT').length }
    : {};

  let body;
  if (resources.error) {
    body = (
      <ErrorState
        title="Could not load the labs and equipment"
        message={errorMessage(resources.error)}
        onRetry={() => setResourcesReload((n) => n + 1)}
      />
    );
  } else if (resourceList && resourceList.length === 0) {
    body = <EmptyState title="No labs or equipment yet" message="Nothing can be booked until a lab attendant adds a lab or equipment." />;
  } else {
    const isLab = kind === 'LAB';
    const activeDay = week && week.days.includes(selectedDay) ? selectedDay : week && (week.days.includes(today) ? today : week.days[0]);

    let grid = null;
    if (slots.error) {
      grid = (
        <div className="p-4">
          <ErrorState title="Could not load this week" message={errorMessage(slots.error)} onRetry={() => setSlotsReload((n) => n + 1)} />
        </div>
      );
    } else if (week && week.times.length === 0) {
      grid = (
        <div className="p-4">
          <EmptyState title="No bookable slots this week" message="There are no 30-minute slots to show for this week. Try the next week." />
        </div>
      );
    } else if (week) {
      grid = (
        <>
          {/* Phone: one day at a time. */}
          <div className="p-4 md:hidden">
            <PillTabs
              label="Day"
              size="sm"
              value={activeDay}
              onChange={setSelectedDay}
              options={week.days.map((d) => ({ value: d, label: d === today ? `Today` : dayShortLabel(d) }))}
            />
            <h2 className="mt-4 text-sm font-semibold text-ink">{dayLongLabel(activeDay)}</h2>
            <ul className="mt-2 divide-y divide-line">
              {week.times.map((t) => {
                const cell = week.cells[`${activeDay}|${t}`];
                if (!cell) return null;
                const m = mineAt(myBookings, active.id, cell);
                return (
                  <li key={t} className="flex items-center gap-3 py-1.5">
                    <span className="w-24 shrink-0 text-sm tabular-nums text-ink-2">
                      {t}–{cell.endTime}
                    </span>
                    <div className="flex-1">
                      <Slot cell={cell} resourceId={active.id} mine={m} now={now} isLab={isLab} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Tablet and desktop: the whole week. */}
          <div className="hidden overflow-x-auto p-4 md:block">
            <table className="w-full min-w-[44rem] table-fixed border-separate border-spacing-x-1.5 border-spacing-y-1 text-center">
              <caption className="sr-only">
                Availability of {active.name} for {weekRangeLabel(from)}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-14 pb-2 text-left text-xs font-medium text-ink-3">
                    <span className="sr-only">Time</span>
                  </th>
                  {week.days.map((d) => {
                    const isToday = d === today;
                    const [wd, dn] = dayShortLabel(d).split(' ');
                    return (
                      <th key={d} scope="col" className="pb-2">
                        <span className={`text-xs font-medium ${isToday ? 'text-accent-ink' : 'text-ink-3'}`}>{wd}</span>{' '}
                        <span
                          className={`ml-0.5 inline-flex size-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                            isToday ? 'bg-accent text-white' : 'text-ink'
                          }`}
                        >
                          {dn}
                        </span>
                        {isToday ? <span className="sr-only"> (today)</span> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {week.times.map((t) => (
                  <tr key={t}>
                    <th scope="row" className="pr-1 text-left align-top text-xs font-normal tabular-nums text-ink-3">
                      {t.endsWith(':00') ? t : <span className="sr-only">{t}</span>}
                    </th>
                    {week.days.map((d) => {
                      const cell = week.cells[`${d}|${t}`];
                      return (
                        <td key={d} className="p-0">
                          {cell ? (
                            <Slot cell={cell} resourceId={active.id} mine={mineAt(myBookings, active.id, cell)} now={now} isLab={isLab} />
                          ) : (
                            <span className="block h-8" />
                          )}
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
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <PillTabs
              label="Type"
              value={kind}
              onChange={(k) => {
                setKind(k);
                setChosenId(null);
              }}
              options={[
                { value: 'LAB', label: 'Labs', count: counts.LAB },
                { value: 'EQUIPMENT', label: 'Equipment', count: counts.EQUIPMENT },
              ]}
            />
            {resourceList ? (
              <PillTabs
                label={kind === 'LAB' ? 'Lab' : 'Equipment'}
                value={active?.id}
                onChange={setChosenId}
                options={ofKind.map((r) => ({ value: r.id, label: r.name }))}
              />
            ) : (
              <Skeleton className="h-11 w-96 max-w-full rounded-[10px]" />
            )}
          </div>
        </div>

        <section className="rounded-panel border border-line bg-surface" aria-label="Week view">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0">
              {active ? (
                <>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                    {active.name}
                    {active.restricted ? (
                      <span className="rounded-md bg-warn-soft px-2 py-0.5 text-xs font-medium text-warn">Needs approval</span>
                    ) : null}
                  </h2>
                  <p className="text-xs text-ink-3">
                    {[active.location, isLab ? 'One group at a time' : `${active.units} units in the pool`].filter(Boolean).join(' · ')}
                  </p>
                </>
              ) : (
                <Skeleton className="h-9 w-48" />
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden text-sm tabular-nums text-ink-2 sm:inline" aria-live="polite">
                {weekRangeLabel(from)}
              </span>
              <PillTabs
                label="Week"
                size="sm"
                value={weekOffset}
                onChange={setWeekOffset}
                options={[
                  { value: 0, label: 'This week' },
                  { value: 1, label: 'Next week' },
                ]}
              />
            </div>
          </div>

          <Handoff key={`${active?.id}-${from}`} ready={Boolean(grid)} skeleton={<GridSkeleton />} label="Loading the week">
            {grid}
          </Handoff>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
            <Legend isLab={isLab} />
            <Link href="/my-bookings" className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 transition-colors hover:text-ink">
              My bookings
              <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </>
    );
  }

  return (
    <div className="page-enter">
      <PageHeader title="Calendar" description="Pick a free 30-minute slot to book it. All times are Pakistan time." />
      {body}
    </div>
  );
}
