'use client';
// Owner: M1 work, done by Talha Irfan (task 3.4); restyled. The user's bookings
// with a status and a hold-to-confirm Cancel. The list refreshes by itself every
// 10 s and when the tab comes back into view, so a waitlisted booking turns into
// Booked without a page reload when someone else cancels.
import { CalendarPlus, ClipboardList } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import PageHeader from '@/components/PageHeader';
import HoldButton from '@/components/ui/HoldButton';
import PillTabs from '@/components/ui/PillTabs';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { api, errorMessage } from '@/lib/api';
import { clearSession, requireAuth } from '@/lib/auth';
import { fmtItems, fmtTime } from '@/lib/format';
import { button, card } from '@/lib/ui';
import { useSession } from '@/lib/useSession';

const REFRESH_MS = 10_000;
const CANCELLABLE = new Set(['BOOKED', 'PENDING', 'WAITLISTED']);
const CLOSED = new Set(['CANCELLED', 'REJECTED']);

const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short' });
const dayNum = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric' });
const monthYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', month: 'short', year: 'numeric' });

const what = (b) => fmtItems(b.items);

// A timetable-style date block: weekday, big day number, month.
function DateBlock({ iso, dim }) {
  const d = new Date(iso);
  return (
    <div className={`w-14 shrink-0 rounded-control border border-line py-1.5 text-center ${dim ? 'bg-canvas' : 'bg-surface'}`}>
      <p className="text-[11px] font-medium text-ink-3">{weekday.format(d)}</p>
      <p className={`text-xl font-semibold leading-6 tabular-nums ${dim ? 'text-ink-2' : 'text-ink'}`}>{dayNum.format(d)}</p>
      <p className="text-[11px] text-ink-3">{monthYear.format(d).split(' ')[0]}</p>
    </div>
  );
}

function BookingRow({ booking, onCancelled, onAuthFailed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waitlisted = booking.status === 'WAITLISTED';
  const closed = CLOSED.has(booking.status);

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await api.del(`/api/bookings/${booking.id}`);
      onCancelled(booking, waitlisted);
    } catch (err) {
      if (err && err.status === 401) return onAuthFailed();
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  let note = null;
  if (booking.status === 'REJECTED' && booking.rejectReason) note = `Reason: ${booking.rejectReason}`;
  else if (waitlisted) note = 'If the slot frees up, it becomes yours automatically.';
  else if (booking.status === 'PENDING') note = 'Waiting for a lab attendant to approve it.';

  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4 sm:flex-nowrap sm:px-5">
      <DateBlock iso={booking.start} dim={closed} />
      <div className="min-w-0 flex-1">
        <p className={`truncate font-medium ${closed ? 'text-ink-2' : 'text-ink'}`}>{what(booking)}</p>
        <p className="mt-0.5 text-sm tabular-nums text-ink-2">
          {fmtTime(booking.start)}–{fmtTime(booking.end)}
          <span className="text-ink-3"> · #{booking.id}</span>
        </p>
        {note ? <p className="mt-1 text-sm text-ink-3">{note}</p> : null}
        {error ? (
          <p role="alert" className="mt-1 text-sm text-bad">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex w-full items-center justify-between gap-4 sm:w-auto sm:justify-end">
        <StatusBadge status={booking.status} />
        {CANCELLABLE.has(booking.status) ? (
          <HoldButton onConfirm={cancel} busy={busy} busyLabel="Cancelling" className="w-44">
            {waitlisted ? 'Hold to leave waitlist' : 'Hold to cancel'}
          </HoldButton>
        ) : (
          <span className="hidden w-44 sm:block" />
        )}
      </div>
    </li>
  );
}

function ListSkeleton() {
  return (
    <div className={`${card} divide-y divide-line`}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="h-[66px] w-14" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3.5 w-28" />
          </div>
          <Skeleton className="hidden h-4 w-20 sm:block" />
          <Skeleton className="hidden h-10 w-44 sm:block" />
        </div>
      ))}
    </div>
  );
}

export default function MyBookingsPage() {
  const router = useRouter();
  const { token } = useSession();
  const [bookings, setBookings] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(0); // time of the last refresh ("now" for sorting)
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('upcoming');
  const previous = useRef(new Map()); // id -> status at the last refresh

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  const onAuthFailed = useCallback(() => {
    clearSession();
    router.replace('/login?next=%2Fmy-bookings');
  }, [router]);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get('/api/bookings/mine');
      const list = data.bookings || [];
      // Tell the user when a waitlisted booking was granted since the last look.
      const granted = list.filter(
        (b) => previous.current.get(b.id) === 'WAITLISTED' && (b.status === 'BOOKED' || b.status === 'PENDING'),
      );
      if (granted.length) {
        setNotice(
          granted
            .map((b) => `Good news: your waitlisted booking for ${what(b)} is now ${b.status === 'BOOKED' ? 'booked' : 'waiting for approval'}.`)
            .join(' '),
        );
      }
      previous.current = new Map(list.map((b) => [b.id, b.status]));
      setBookings(list);
      setFetchedAt(Date.now());
      setError(null);
    } catch (err) {
      if (err && err.status === 401) return onAuthFailed();
      setError(err); // keep showing the last list if there is one
    }
  }, [onAuthFailed]);

  // First load, then every 10 s while the tab is visible, and on coming back to it.
  useEffect(() => {
    if (!token) return undefined;
    const first = setTimeout(refresh, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [token, refresh]);

  const onCancelled = useCallback(
    (booking, waitlisted) => {
      setNotice(waitlisted ? `You left the waitlist for ${what(booking)}.` : `Your booking for ${what(booking)} was cancelled.`);
      refresh();
    },
    [refresh],
  );

  if (!token) return null;

  const now = fetchedAt;
  const upcoming = (bookings || [])
    .filter((b) => new Date(b.end).getTime() > now && !CLOSED.has(b.status))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const earlier = (bookings || [])
    .filter((b) => !upcoming.includes(b))
    .sort((a, b) => new Date(b.start) - new Date(a.start));
  const shown = tab === 'upcoming' ? upcoming : earlier;

  let list;
  if (shown.length === 0) {
    list =
      tab === 'upcoming' ? (
        <EmptyState icon={ClipboardList} title="No upcoming bookings" message="Pick a free slot in the calendar to book a lab or equipment.">
          <Link href="/calendar" className={button.primary}>
            Open the calendar
          </Link>
        </EmptyState>
      ) : (
        <EmptyState icon={ClipboardList} title="Nothing here yet" message="Past, cancelled and rejected bookings show up here." />
      );
  } else {
    list = (
      <ul className={`${card} divide-y divide-line`}>
        {shown.map((b) => (
          <BookingRow key={`${b.id}-${b.status}`} booking={b} onCancelled={onCancelled} onAuthFailed={onAuthFailed} />
        ))}
      </ul>
    );
  }

  return (
    <div className="page-enter">
      <PageHeader title="My bookings" description="Updates by itself every few seconds.">
        <Link href="/book" className={button.primary}>
          <CalendarPlus size={16} strokeWidth={1.75} aria-hidden="true" />
          New booking
        </Link>
      </PageHeader>

      <div aria-live="polite">
        {notice ? (
          <p className="mb-4 flex items-center gap-2 rounded-card border border-ok/25 bg-ok-soft px-4 py-3 text-sm text-ink">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-ok" />
            {notice}
          </p>
        ) : null}
      </div>

      {bookings === null && error ? (
        <ErrorState
          title="Could not load your bookings"
          message={errorMessage(error)}
          onRetry={() => {
            setError(null);
            refresh();
          }}
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <PillTabs
              label="Bookings"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'upcoming', label: 'Upcoming', count: bookings ? upcoming.length : undefined },
                { value: 'earlier', label: 'Past and closed', count: bookings ? earlier.length : undefined },
              ]}
            />
            {error ? <p className="text-sm text-warn">Could not refresh just now. Trying again shortly.</p> : null}
          </div>
          <Handoff ready={bookings !== null} skeleton={<ListSkeleton />} label="Loading your bookings">
            {list}
          </Handoff>
        </>
      )}
    </div>
  );
}
