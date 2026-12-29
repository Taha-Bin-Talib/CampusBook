'use client';
// Owner: M1 work, done by Talha Irfan (task 3.4). The user's bookings with a
// status badge and a Cancel button. The list refreshes by itself every 10 s and
// when the tab comes back into view, so a waitlisted booking turns into Booked
// without a page reload when someone else cancels.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import Loading from '@/components/Loading';
import { api, errorMessage } from '@/lib/api';
import { clearSession, requireAuth } from '@/lib/auth';
import { useSession } from '@/lib/useSession';

const REFRESH_MS = 10_000;

// Text first, colour second: every badge says its status in words.
const BADGES = {
  BOOKED: { label: 'Booked', className: 'border-green-700 bg-green-50 text-green-900' },
  PENDING: { label: 'Pending approval', className: 'border-amber-700 bg-amber-50 text-amber-900' },
  WAITLISTED: { label: 'Waitlisted', className: 'border-blue-700 bg-blue-50 text-blue-900' },
  PROCESSING: { label: 'Processing', className: 'border-slate-500 bg-slate-50 text-slate-800' },
  REJECTED: { label: 'Rejected', className: 'border-red-700 bg-red-50 text-red-900' },
  CANCELLED: { label: 'Cancelled', className: 'border-slate-400 bg-slate-100 text-slate-700' },
};
const CANCELLABLE = new Set(['BOOKED', 'PENDING', 'WAITLISTED']);
const CLOSED = new Set(['CANCELLED', 'REJECTED']);

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false,
});

function when(booking) {
  const start = new Date(booking.start);
  const end = new Date(booking.end);
  return `${dayFormat.format(start)}, ${timeFormat.format(start)}–${timeFormat.format(end)}`;
}

function what(booking) {
  return booking.items
    .map((item) => (item.units > 1 ? `${item.resourceName} × ${item.units}` : item.resourceName))
    .join(', ');
}

function StatusBadge({ status }) {
  const badge = BADGES[status] || { label: status, className: 'border-slate-400 bg-white text-slate-800' };
  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${badge.className}`}>
      {badge.label}
    </span>
  );
}

function BookingCard({ booking, onCancelled, onAuthFailed }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keepRef = useRef(null);
  const startRef = useRef(null);
  const waitlisted = booking.status === 'WAITLISTED';
  const cancelLabel = waitlisted ? 'Leave waitlist' : 'Cancel booking';

  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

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
      setConfirming(false);
    }
  }

  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{what(booking)}</h3>
          <p className="mt-1 text-slate-700">{when(booking)}</p>
        </div>
        <StatusBadge status={booking.status} />
      </div>

      {booking.status === 'REJECTED' && booking.rejectReason ? (
        <p className="mt-3 text-slate-800">
          <span className="font-medium">Reason: </span>
          {booking.rejectReason}
        </p>
      ) : null}
      {waitlisted ? (
        <p className="mt-3 text-slate-700">You will get this slot automatically if it becomes free.</p>
      ) : null}
      {booking.status === 'PENDING' ? (
        <p className="mt-3 text-slate-700">A lab attendant needs to approve this booking.</p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 font-medium text-red-800">{error}</p>
      ) : null}

      {CANCELLABLE.has(booking.status) ? (
        confirming ? (
          <div role="group" aria-label="Confirm cancellation" className="mt-4 rounded-md border border-red-200 bg-red-50 p-3">
            <p className="font-medium text-red-900">
              {waitlisted ? 'Leave the waitlist for this slot?' : 'Cancel this booking? The slot goes to the next person waiting.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={cancel}
                disabled={busy}
                className="min-h-11 rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-70"
              >
                {busy ? 'Cancelling…' : waitlisted ? 'Yes, leave waitlist' : 'Yes, cancel booking'}
              </button>
              <button
                ref={keepRef}
                type="button"
                onClick={() => {
                  setConfirming(false);
                  startRef.current?.focus();
                }}
                disabled={busy}
                className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                {waitlisted ? 'Stay on waitlist' : 'Keep booking'}
              </button>
            </div>
          </div>
        ) : (
          <button
            ref={startRef}
            type="button"
            onClick={() => setConfirming(true)}
            className="mt-4 min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            {cancelLabel}
          </button>
        )
      ) : null}
    </li>
  );
}

export default function MyBookingsPage() {
  const router = useRouter();
  const { token } = useSession();
  const [bookings, setBookings] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(0); // time of the last refresh ("now" for sorting)
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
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
    // Not called synchronously in the effect body (React lint rule); same effect.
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

  if (!token) return <Loading label="Checking your session…" />;

  let body;
  if (bookings === null && error) {
    body = (
      <ErrorState
        title="Could not load your bookings"
        message={errorMessage(error)}
        onRetry={() => {
          setError(null);
          refresh();
        }}
      />
    );
  } else if (bookings === null) {
    body = <Loading label="Loading your bookings…" />;
  } else {
    const now = fetchedAt;
    const upcoming = bookings
      .filter((b) => new Date(b.end).getTime() > now && !CLOSED.has(b.status))
      .sort((a, b) => new Date(a.start) - new Date(b.start));
    const earlier = bookings.filter((b) => !upcoming.includes(b));

    body = (
      <>
        {error ? (
          <p role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-amber-900">
            Could not refresh just now. Showing the last list; it will try again shortly.
          </p>
        ) : null}

        <h2 className="text-xl font-semibold text-slate-900">Upcoming</h2>
        {upcoming.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="No upcoming bookings" message="Pick a free slot in the calendar to book a lab or equipment.">
              <Link
                href="/calendar"
                className="inline-flex min-h-11 items-center rounded-md bg-indigo-700 px-5 py-2 font-medium text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                Open the calendar
              </Link>
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {upcoming.map((b) => (
              <BookingCard key={`${b.id}-${b.status}`} booking={b} onCancelled={onCancelled} onAuthFailed={onAuthFailed} />
            ))}
          </ul>
        )}

        {earlier.length ? (
          <details className="mt-8">
            <summary className="min-h-11 cursor-pointer py-2 text-lg font-semibold text-slate-900">
              Past, cancelled and rejected ({earlier.length})
            </summary>
            <ul className="mt-3 space-y-3">
              {earlier.map((b) => (
                <BookingCard key={`${b.id}-${b.status}`} booking={b} onCancelled={onCancelled} onAuthFailed={onAuthFailed} />
              ))}
            </ul>
          </details>
        ) : null}
      </>
    );
  }

  return (
    <section className="py-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">My bookings</h1>
          <p className="mt-2 text-slate-700">This list updates by itself every few seconds.</p>
        </div>
        <Link
          href="/book"
          className="inline-flex min-h-11 items-center rounded-md border border-slate-300 bg-white px-4 py-2 font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          New booking
        </Link>
      </div>

      <div aria-live="polite" className="mt-4">
        {notice ? (
          <p className="rounded-md border border-green-300 bg-green-50 px-4 py-3 text-green-900">{notice}</p>
        ) : null}
      </div>

      <div className="mt-6">{body}</div>
    </section>
  );
}
