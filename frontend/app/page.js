'use client';
// Home. Guests get the landing page; signed-in users get an overview of their
// bookings and today's labs, built only from existing API data.
import { ArrowRight, CalendarDays, CalendarPlus, Clock3, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import Logo from '@/components/Logo';
import TimetablePreview from '@/components/TimetablePreview';
import PageHeader from '@/components/PageHeader';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { api } from '@/lib/api';
import { todayPkt } from '@/lib/calendar';
import { fmtItems, fmtRange, fmtTime } from '@/lib/format';
import { button, card } from '@/lib/ui';
import { useApiData } from '@/lib/useApiData';
import { useSession } from '@/lib/useSession';

/* ---------- Landing (guests) ---------- */

function Landing() {
  return (
    <div className="flex min-h-screen flex-col">
      <section className="on-navy relative flex flex-1 flex-col overflow-hidden bg-navy text-navy-ink">
        <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo onNavy sub={false} />
          <nav aria-label="Account" className="flex items-center gap-2">
            <Link href="/login" className="rounded-control px-3 py-2 text-sm font-medium text-navy-ink-2 transition-colors hover:text-navy-ink">
              Log in
            </Link>
            <Link href="/signup" className={button.primary}>
              Create account
            </Link>
          </nav>
        </header>
        <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[1fr_minmax(0,520px)] lg:pb-20">
          <div className="page-enter">
            <p className="text-sm font-medium text-accent-bright">UMT · School of Systems and Technology</p>
            <h1 className="mt-3 max-w-xl text-4xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-5xl">
              Book SST labs and equipment, one slot at a time
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-navy-ink-2">
              See which labs, kits and cameras are free this week, book a 30-minute slot, and join the waitlist when
              it is full. A slot is never given to two groups.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className={`${button.primary} h-11 px-5`}>
                Create account
                <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <Link href="/login" className="rounded-control px-3 py-2 text-sm font-medium text-navy-ink-2 transition-colors hover:text-navy-ink">
                I already have one
              </Link>
            </div>
            <p className="mt-6 text-xs text-navy-ink-2/80">Use your @umt.edu.pk email.</p>
          </div>
          <div className="page-enter [animation-delay:80ms]">
            <TimetablePreview />
          </div>
        </div>
      </section>
      <footer className="bg-navy px-4 pb-6 text-center text-xs text-navy-ink-2/70">
        CampusBook · Operating Systems Lab project, UMT School of Systems and Technology
      </footer>
    </div>
  );
}

/* ---------- Overview (signed in) ---------- */

function Stat({ label, value, href, hint }) {
  return (
    <Link href={href} className={`${card} group block p-3 transition-colors duration-[var(--dur-fast)] hover:border-line-strong sm:p-5`}>
      <p className="text-xs text-ink-2 sm:text-sm">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink sm:mt-2 sm:text-3xl">{value}</p>
      <p className="mt-1 hidden text-xs text-ink-3 transition-colors group-hover:text-ink-2 sm:block">{hint}</p>
    </Link>
  );
}

function relativeDay(iso) {
  const days = Math.round((Date.parse(`${todayPkt(Date.parse(iso))}T00:00:00Z`) - Date.parse(`${todayPkt()}T00:00:00Z`)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

// Today in each lab: free now, or taken until when, and the next free slot.
function LabsToday({ labs }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let active = true;
    const today = todayPkt();
    Promise.all(
      labs.map((lab) =>
        api
          .get(`/api/resources/${lab.id}/availability?from=${today}&days=1`)
          .then((d) => ({ lab, slots: d.slots || [] }))
          .catch(() => ({ lab, slots: null })),
      ),
    ).then((r) => active && setRows({ at: Date.now(), list: r }));
    return () => {
      active = false;
    };
  }, [labs]);

  return (
    <section className={`${card} p-5`} aria-labelledby="labs-today">
      <div className="flex items-center justify-between">
        <h2 id="labs-today" className="text-base font-semibold text-ink">
          Labs today
        </h2>
        <Link href="/calendar" className="text-xs font-medium text-ink-2 transition-colors hover:text-ink">
          Calendar
        </Link>
      </div>
      <Handoff
        ready={rows !== null}
        label="Loading labs"
        skeleton={
          <ul className="mt-4 space-y-3">
            {labs.map((l) => (
              <li key={l.id} className="flex items-center justify-between">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-24" />
              </li>
            ))}
          </ul>
        }
      >
        <ul className="mt-3 divide-y divide-line">
          {(rows?.list || []).map(({ lab, slots }) => {
            const now = rows.at;
            const current = slots?.find((s) => Date.parse(s.start) <= now && now < Date.parse(s.end));
            const nextFree = slots?.find((s) => Date.parse(s.start) > now && s.free > 0);
            let state;
            if (!slots) state = <span className="text-ink-3">Could not check</span>;
            else if (current && current.free > 0)
              state = (
                <span className="inline-flex items-center gap-2 text-ok">
                  <span aria-hidden="true" className="size-2 rounded-full bg-ok" />
                  Free now
                </span>
              );
            else if (nextFree) state = <span className="text-ink-2">Free from {fmtTime(nextFree.start)}</span>;
            else state = <span className="text-ink-3">No free slot left today</span>;
            return (
              <li key={lab.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-ink">
                  {lab.name}
                  {lab.restricted ? <span className="text-ink-3"> · approval</span> : null}
                </span>
                <span className="tabular-nums">{state}</span>
              </li>
            );
          })}
        </ul>
      </Handoff>
    </section>
  );
}

function Overview({ user }) {
  const mine = useApiData('/api/bookings/mine');
  const resources = useApiData('/api/resources');
  const pending = useApiData(user?.role === 'ADMIN' ? '/api/admin/bookings/pending' : null);
  const [now] = useState(() => Date.now());

  const list = mine.data?.bookings || null;
  const upcoming = useMemo(
    () => (list || []).filter((b) => Date.parse(b.end) > now && b.status !== 'CANCELLED' && b.status !== 'REJECTED').sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
    [list, now],
  );
  const count = (s) => upcoming.filter((b) => b.status === s).length;
  const next = upcoming.find((b) => b.status === 'BOOKED' || b.status === 'PENDING');
  const labs = useMemo(() => (resources.data?.resources || []).filter((r) => r.kind === 'LAB'), [resources.data]);

  return (
    <div className="page-enter">
      <PageHeader title="Overview" description="Your bookings and the labs today">
        <Link href="/book" className={button.primary}>
          <CalendarPlus size={16} strokeWidth={1.75} aria-hidden="true" />
          New booking
        </Link>
      </PageHeader>

      <Handoff
        ready={list !== null}
        label="Loading your bookings"
        skeleton={
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${card} space-y-3 p-3 sm:p-5`}>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-10" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
        }
      >
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <Stat label="Booked" value={count('BOOKED')} href="/my-bookings" hint="Upcoming slots that are yours" />
          <Stat label="Pending" value={count('PENDING')} href="/my-bookings" hint="Restricted labs" />
          <Stat label="On the waitlist" value={count('WAITLISTED')} href="/my-bookings" hint="Yours if someone cancels" />
        </div>
      </Handoff>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="rounded-panel border border-line bg-surface p-5 sm:p-6" aria-labelledby="next-booking">
          <h2 id="next-booking" className="text-base font-semibold text-ink">
            Next booking
          </h2>
          <Handoff ready={list !== null} label="Loading" skeleton={<Skeleton className="mt-4 h-28 w-full" />}>
            {next ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-6 rounded-card border-l-2 border-accent bg-accent-soft/60 p-5">
                <div>
                  <p className="text-sm font-medium text-accent-ink">{relativeDay(next.start)}</p>
                  <p className="mt-1 text-xl font-semibold text-ink">{fmtItems(next.items)}</p>
                  <p className="mt-1 flex items-center gap-2 text-sm tabular-nums text-ink-2">
                    <Clock3 size={15} strokeWidth={1.5} aria-hidden="true" />
                    {fmtRange(next.start, next.end)}
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                  <StatusBadge status={next.status} />
                  <Link href="/my-bookings" className={button.secondary}>
                    My bookings
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-card border border-dashed border-line-strong p-5">
                <p className="text-sm text-ink-2">Nothing booked yet. Find a free slot in the calendar.</p>
                <Link href="/calendar" className={button.secondary}>
                  <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
                  Open the calendar
                </Link>
              </div>
            )}
          </Handoff>

          {upcoming.length > 1 ? (
            <ul className="mt-5 divide-y divide-line border-t border-line">
              {upcoming.filter((b) => b !== next).slice(0, 4).map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{fmtItems(b.items)}</span>
                    <span className="block tabular-nums text-ink-3">{fmtRange(b.start, b.end)}</span>
                  </span>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <div className="space-y-6">
          {labs.length ? <LabsToday labs={labs} /> : null}
          {pending.data ? (
            <Link href="/admin" className={`${card} flex items-center justify-between gap-4 p-5 transition-colors hover:border-line-strong`}>
              <span className="flex items-center gap-3">
                <span className="inline-flex size-9 items-center justify-center rounded-full bg-navy text-navy-ink">
                  <ShieldCheck size={17} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-medium text-ink">Approvals</span>
                  <span className="block text-xs text-ink-3">Restricted-lab requests</span>
                </span>
              </span>
              <span className="text-2xl font-semibold tabular-nums text-ink">{pending.data.bookings?.length ?? 0}</span>
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const { token, user } = useSession();
  return token ? <Overview user={user} /> : <Landing />;
}
