'use client';
// Booking history (task 3.3, restyled): every booking, filtered by status on
// the server, searched here, and exported as CSV for Excel.
import { Download, History } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import PageHeader from '@/components/PageHeader';
import PillTabs from '@/components/ui/PillTabs';
import SearchExpand from '@/components/ui/SearchExpand';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { api, errorMessage } from '@/lib/api';
import { getToken, requireAuth } from '@/lib/auth';
import { fmtItems, fmtRange, fmtStamp } from '@/lib/format';
import { button, card } from '@/lib/ui';
import { useSession } from '@/lib/useSession';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'WAITLISTED', label: 'Waitlisted' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'REJECTED', label: 'Rejected' },
];

function TableSkeleton() {
  return (
    <div className={`${card} overflow-hidden`}>
      <div className="border-b border-line bg-canvas px-4 py-3">
        <Skeleton className="h-3.5 w-64" />
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-line px-4 py-3.5 last:border-0">
          <Skeleton className="h-3.5 w-10" />
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
}

export default function AdminHistoryPage() {
  const router = useRouter();
  const { token, user } = useSession();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [result, setResult] = useState({ status: null, bookings: null });
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  useEffect(() => {
    if (!token || !isAdmin) return undefined;
    let active = true;
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    api
      .get(`/api/admin/history${query}`)
      .then((data) => {
        if (!active) return;
        setResult({ status, bookings: data.bookings || [] });
        setError('');
      })
      .catch((err) => active && setError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [token, isAdmin, status, reload]);

  // Only show rows that belong to the filter currently chosen.
  const bookings = result.status === status ? result.bookings : null;

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!bookings || !term) return bookings || [];
    return bookings.filter((b) =>
      [b.id, b.user?.name, b.user?.email, b.status, fmtItems(b.items)].some((v) => String(v || '').toLowerCase().includes(term)),
    );
  }, [bookings, search]);

  async function exportCsv() {
    setExporting(true);
    setExportError('');
    try {
      const baseUrl = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
      const query = status ? `?status=${encodeURIComponent(status)}` : '';
      const response = await fetch(`${baseUrl}/api/admin/history/export${query}`, {
        headers: { Accept: 'text/csv', Authorization: `Bearer ${getToken()}` },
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
      link.download = `campusbook-history${status ? `-${status.toLowerCase()}` : ''}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err.message || 'Could not export the booking history.');
    } finally {
      setExporting(false);
    }
  }

  if (!token) return null;
  if (!isAdmin) {
    return (
      <EmptyState icon={History} title="For lab attendants only" message="Booking history is for the lab attendants.">
        <Link href="/" className={button.secondary}>
          Go to the overview
        </Link>
      </EmptyState>
    );
  }

  const th = 'px-4 py-2.5 text-left text-xs font-medium text-ink-3';
  const td = 'px-4 py-3 align-top text-sm';

  return (
    <div className="page-enter">
      <PageHeader title="Booking history" description="Every booking, newest first. The CSV opens in Excel.">
        <button type="button" onClick={exportCsv} disabled={exporting} className={button.secondary}>
          <Download size={16} strokeWidth={1.75} aria-hidden="true" />
          {exporting ? 'Exporting' : status ? 'Export these as CSV' : 'Export CSV'}
        </button>
      </PageHeader>

      {exportError ? (
        <p role="alert" className="mb-4 rounded-card border border-bad/25 bg-bad-soft px-4 py-3 text-sm text-ink">
          {exportError}
        </p>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PillTabs label="Status" value={status} onChange={setStatus} options={FILTERS} />
        <SearchExpand value={search} onChange={setSearch} label="Search bookings" placeholder="ID, student, email or lab" />
      </div>

      {error && !bookings ? (
        <ErrorState title="Could not load the history" message={error} onRetry={() => setReload((n) => n + 1)} />
      ) : (
        <Handoff key={status} ready={bookings !== null} skeleton={<TableSkeleton />} label="Loading history">
          {rows.length === 0 ? (
            <EmptyState icon={History} title="No bookings match" message={search ? 'Try another search.' : 'There are no bookings with this status yet.'} />
          ) : (
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full min-w-[760px] border-collapse">
                <caption className="sr-only">Booking history</caption>
                <thead className="border-b border-line bg-canvas">
                  <tr>
                    <th scope="col" className={th}>
                      ID
                    </th>
                    <th scope="col" className={th}>
                      Student
                    </th>
                    <th scope="col" className={th}>
                      Booked
                    </th>
                    <th scope="col" className={th}>
                      When
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((b) => (
                    <tr key={b.id} className="transition-colors duration-[var(--dur-fast)] hover:bg-canvas">
                      <td className={`${td} tabular-nums text-ink-3`}>#{b.id}</td>
                      <td className={td}>
                        <p className="text-ink">{b.user?.name || 'Unknown'}</p>
                        <p className="text-xs text-ink-3">{b.user?.email}</p>
                      </td>
                      <td className={`${td} text-ink`}>{fmtItems(b.items)}</td>
                      <td className={`${td} tabular-nums`}>
                        <p className="text-ink">{fmtRange(b.start, b.end)}</p>
                        <p className="text-xs text-ink-3">sent {fmtStamp(b.createdAt)}</p>
                      </td>
                      <td className={td}>
                        <StatusBadge status={b.status} />
                        {b.rejectReason ? <p className="mt-1 max-w-56 text-xs text-ink-3">{b.rejectReason}</p> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Handoff>
      )}
      {bookings ? (
        <p className="mt-3 text-xs tabular-nums text-ink-3">
          {rows.length} of {bookings.length} bookings
        </p>
      ) : null}
    </div>
  );
}
