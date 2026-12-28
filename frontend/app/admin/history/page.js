'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { useSession } from '@/lib/useSession';
import Loading from '@/components/Loading';
import ErrorState from '@/components/ErrorState';
import EmptyState from '@/components/EmptyState';

const STATUSES = [
  'PROCESSING',
  'BOOKED',
  'PENDING',
  'WAITLISTED',
  'CANCELLED',
  'REJECTED',
];

function formatDate(value) {
  return value
    ? new Date(value).toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi',
      })
    : '—';
}

export default function AdminHistoryPage() {
  const { token, user } = useSession();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const loadHistory = useCallback(async () => {
    try {
      setError('');
      const query = status ? `?status=${encodeURIComponent(status)}` : '';
      const data = await api.get(`/api/admin/history${query}`);
      setBookings(data.bookings || []);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    if (!token || user?.role !== 'ADMIN') return;

    let active = true;
    const query = status ? `?status=${encodeURIComponent(status)}` : '';

    api.get(`/api/admin/history${query}`)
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
  }, [token, user?.role, status]);

  const filteredBookings = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return bookings;

    return bookings.filter((booking) => {
      const resourceNames = (booking.items || [])
        .map((item) => item.resourceName)
        .join(' ');

      return [
        booking.id,
        booking.user?.name,
        booking.user?.email,
        booking.status,
        resourceNames,
      ].some((value) => String(value || '').toLowerCase().includes(term));
    });
  }, [bookings, search]);

  async function exportCsv() {
    setExporting(true);
    setExportError('');

    try {
      const baseUrl = (
        process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
      ).replace(/\/+$/, '');

      const query = status ? `?status=${encodeURIComponent(status)}` : '';
      const response = await fetch(`${baseUrl}/api/admin/history/export${query}`, {
        headers: {
          Accept: 'text/csv',
          Authorization: `Bearer ${getToken()}`,
        },
      });

      if (!response.ok) {
        let message = `Export failed (HTTP ${response.status}).`;
        try {
          const data = await response.json();
          message = data?.error?.message || message;
        } catch {
          // Keep the HTTP error message.
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'campusbook-booking-history.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err.message || 'Could not export booking history.');
    } finally {
      setExporting(false);
    }
  }

  if (!token) {
    return (
      <EmptyState
        title="Log in required"
        message="Please log in with an administrator account to view booking history."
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
        message="You do not have permission to view booking history."
      >
        <Link href="/" className="font-medium text-indigo-700 underline">
          Return home
        </Link>
      </EmptyState>
    );
  }

  if (loading) return <Loading label="Loading booking history..." />;

  return (
    <section className="mx-auto max-w-6xl py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Booking history</h1>
          <p className="mt-2 text-slate-600">
            Review bookings, filter records and export a CSV file.
          </p>
        </div>
        <Link
          href="/admin"
          className="min-h-11 rounded-md border border-indigo-700 px-4 py-2 font-medium text-indigo-700 hover:bg-indigo-50"
        >
          Back to admin
        </Link>
      </div>

      <div className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <div>
          <label htmlFor="status-filter" className="block font-medium text-slate-900">
            Filter by status
          </label>
          <select
            id="status-filter"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="mt-1 min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="history-search" className="block font-medium text-slate-900">
            Search bookings
          </label>
          <input
            id="history-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Booking ID, student, email or resource"
            className="mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3 py-2"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting}
            className="min-h-11 rounded-md bg-indigo-700 px-5 py-2 font-medium text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            {exporting ? 'Preparing export...' : 'Export CSV for Excel'}
          </button>
          <p className="mt-2 text-sm text-slate-500">
            The export follows the selected status filter.
          </p>
          {exportError && (
            <p role="alert" className="mt-2 text-sm text-red-700">{exportError}</p>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-6">
          <ErrorState
            title="Could not load booking history"
            message={error}
            onRetry={loadHistory}
          />
        </div>
      )}

      {!error && filteredBookings.length === 0 && (
        <div className="mt-6">
          <EmptyState
            title="No matching bookings"
            message="Try changing the status filter or search term."
          />
        </div>
      )}

      {!error && filteredBookings.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[850px] border-collapse text-left text-sm">
            <thead className="bg-slate-100 text-slate-800">
              <tr>
                <th className="p-3">Booking</th>
                <th className="p-3">Student</th>
                <th className="p-3">Resources</th>
                <th className="p-3">Start</th>
                <th className="p-3">End</th>
                <th className="p-3">Status</th>
                <th className="p-3">Rejection reason</th>
              </tr>
            </thead>
            <tbody>
              {filteredBookings.map((booking) => (
                <tr key={booking.id} className="border-t border-slate-200 align-top">
                  <td className="p-3 font-medium text-slate-900">#{booking.id}</td>
                  <td className="p-3">
                    <p className="font-medium">{booking.user?.name || 'Unknown'}</p>
                    <p className="text-slate-500">{booking.user?.email || '—'}</p>
                  </td>
                  <td className="p-3">
                    {(booking.items || []).map((item) => (
                      <p key={item.resourceId}>
                        {item.resourceName} ({item.units})
                      </p>
                    ))}
                  </td>
                  <td className="p-3">{formatDate(booking.start)}</td>
                  <td className="p-3">{formatDate(booking.end)}</td>
                  <td className="p-3">{booking.status}</td>
                  <td className="max-w-xs whitespace-normal p-3">
                    {booking.rejectReason || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-slate-200 px-3 py-3 text-sm text-slate-600">
            Showing {filteredBookings.length} booking(s).
          </p>
        </div>
      )}
    </section>
  );
}
