'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/useSession';
import Loading from '@/components/Loading';
import ErrorState from '@/components/ErrorState';
import EmptyState from '@/components/EmptyState';

function formatDate(value) {
  return new Date(value).toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Karachi',
  });
}

export default function AdminPage() {
  const { token, user } = useSession();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reasons, setReasons] = useState({});

  const loadBookings = useCallback(async () => {
    try {
      setError('');
      const data = await api.get('/api/admin/bookings/pending');
      setBookings(data.bookings || []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token || user?.role !== 'ADMIN') return;

    let active = true;

    api.get('/api/admin/bookings/pending')
      .then((data) => {
        if (active) {
          setBookings(data.bookings || []);
          setError('');
        }
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, user?.role]);

  async function handleApprove(id) {
    setBusyId(id);
    setActionError('');

    try {
      await api.post(`/api/admin/bookings/${id}/approve`, {});
      await loadBookings();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(id) {
    const reason = (reasons[id] || '').trim();

    if (!reason) {
      setActionError(`Please enter a rejection reason for booking #${id}.`);
      return;
    }

    setBusyId(id);
    setActionError('');

    try {
      await api.post(`/api/admin/bookings/${id}/reject`, { reason });
      setReasons((current) => ({ ...current, [id]: '' }));
      await loadBookings();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!token) {
    return (
      <EmptyState
        title="Log in required"
        message="Please log in with an administrator account to access this page."
      >
        <Link href="/login" className="font-medium text-indigo-700 underline">
          Log in
        </Link>
      </EmptyState>
    );
  }

  if (user?.role !== 'ADMIN') {
    return (
      <EmptyState
        title="Access denied"
        message="You do not have permission to access the admin dashboard."
      >
        <Link href="/" className="font-medium text-indigo-700 underline">
          Return home
        </Link>
      </EmptyState>
    );
  }

  if (loading) return <Loading label="Loading pending bookings..." />;

  return (
    <section className="mx-auto max-w-5xl py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Admin dashboard</h1>
          <p className="mt-2 text-slate-600">
            Review restricted-resource bookings and approve or reject requests.
          </p>
        </div>
        <Link
          href="/admin/history"
          className="min-h-11 rounded-md border border-indigo-700 px-4 py-2 font-medium text-indigo-700 hover:bg-indigo-50"
        >
          View booking history
        </Link>
      </div>

      {error && (
        <div className="mt-6">
          <ErrorState
            title="Could not load pending bookings"
            message={error}
            onRetry={loadBookings}
          />
        </div>
      )}

      {actionError && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-red-800">
          {actionError}
        </p>
      )}

      {!error && bookings.length === 0 && (
        <div className="mt-6">
          <EmptyState
            title="No pending bookings"
            message="There are no booking requests waiting for approval."
          />
        </div>
      )}

      <div className="mt-6 space-y-5">
        {bookings.map((booking) => (
          <article
            key={booking.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Booking #{booking.id}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Submitted: {formatDate(booking.createdAt)}
                </p>
              </div>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-900">
                Pending approval
              </span>
            </div>

            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="font-medium text-slate-900">Student</p>
                <p className="text-slate-600">
                  {booking.user?.name || 'Unknown'} · {booking.user?.email || 'No email'}
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-900">Booking time</p>
                <p className="text-slate-600">
                  {formatDate(booking.start)} – {formatDate(booking.end)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="font-medium text-slate-900">Requested resources</p>
                <ul className="mt-1 list-inside list-disc text-slate-600">
                  {booking.items?.map((item) => (
                    <li key={item.resourceId}>
                      {item.resourceName} — {item.units} unit(s)
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-5 border-t border-slate-200 pt-4">
              <label
                htmlFor={`reason-${booking.id}`}
                className="block text-sm font-medium text-slate-900"
              >
                Rejection reason (required to reject)
              </label>
              <textarea
                id={`reason-${booking.id}`}
                rows={2}
                maxLength={500}
                value={reasons[booking.id] || ''}
                onChange={(event) =>
                  setReasons((current) => ({
                    ...current,
                    [booking.id]: event.target.value,
                  }))
                }
                placeholder="Explain why this booking is being rejected..."
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600"
              />

              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleApprove(booking.id)}
                  className="min-h-11 rounded-md bg-green-700 px-5 py-2 font-medium text-white hover:bg-green-800 disabled:opacity-50"
                >
                  {busyId === booking.id ? 'Processing...' : 'Approve booking'}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleReject(booking.id)}
                  className="min-h-11 rounded-md bg-red-700 px-5 py-2 font-medium text-white hover:bg-red-800 disabled:opacity-50"
                >
                  Reject booking
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
