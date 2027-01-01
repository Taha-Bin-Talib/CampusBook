'use client';
// Approvals (task 3.3, restyled): restricted-lab bookings waiting for a lab
// attendant. Approve is one click; Reject asks for a reason and is confirmed
// by holding the button, because it cannot be undone.
import { Check, History, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import PageHeader from '@/components/PageHeader';
import HoldButton from '@/components/ui/HoldButton';
import SearchExpand from '@/components/ui/SearchExpand';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
import { api, errorMessage } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { fmtItems, fmtRange, fmtStamp } from '@/lib/format';
import { button, card, input } from '@/lib/ui';
import { useSession } from '@/lib/useSession';

function initials(name = '') {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase();
}

function Request({ booking, busy, onApprove, onReject }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const name = booking.user?.name || 'Unknown student';

  return (
    <li className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-xs font-semibold text-ink-2">
            {initials(name)}
          </span>
          <div className="min-w-0">
            <p className="font-medium text-ink">{fmtItems(booking.items)}</p>
            <p className="mt-0.5 text-sm tabular-nums text-ink">{fmtRange(booking.start, booking.end)}</p>
            <p className="mt-1 text-sm text-ink-2">
              {name}
              {booking.user?.email ? <span className="text-ink-3"> · {booking.user.email}</span> : null}
            </p>
            <p className="mt-0.5 text-xs text-ink-3">
              #{booking.id} · sent {fmtStamp(booking.createdAt)}
            </p>
          </div>
        </div>
        {!rejecting ? (
          <div className="flex items-center gap-2">
            <button type="button" className={button.secondary} disabled={busy} onClick={() => setRejecting(true)}>
              Reject
            </button>
            <button type="button" className={button.primary} disabled={busy} onClick={() => onApprove(booking.id)}>
              <Check size={16} strokeWidth={1.75} aria-hidden="true" />
              {busy ? 'Saving' : 'Approve'}
            </button>
          </div>
        ) : null}
      </div>

      {rejecting ? (
        <div className="mt-4 border-t border-line pt-4 page-enter">
          <label htmlFor={`reason-${booking.id}`} className="block text-sm font-medium text-ink">
            Reason for the student
          </label>
          <textarea
            id={`reason-${booking.id}`}
            rows={2}
            autoFocus
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError('');
            }}
            placeholder="For example: the lab is closed for maintenance that afternoon"
            className={`${input} mt-1.5 min-h-16 py-2`}
          />
          {error ? <p className="mt-1.5 text-sm text-bad">{error}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <HoldButton
              busy={busy}
              busyLabel="Rejecting"
              className="w-48"
              onConfirm={() => {
                if (!reason.trim()) return setError('Write a reason first, so the student knows why.');
                onReject(booking.id, reason.trim());
              }}
            >
              Hold to reject
            </HoldButton>
            <button
              type="button"
              className={button.quiet}
              onClick={() => {
                setRejecting(false);
                setReason('');
                setError('');
              }}
            >
              Keep it pending
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function QueueSkeleton() {
  return (
    <ul className="space-y-3">
      {[0, 1, 2].map((i) => (
        <li key={i} className={`${card} flex items-start gap-3 p-5`}>
          <Skeleton className="size-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3.5 w-56" />
            <Skeleton className="h-3.5 w-48" />
          </div>
          <Skeleton className="hidden h-10 w-44 sm:block" />
        </li>
      ))}
    </ul>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const { token, user } = useSession();
  const [bookings, setBookings] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  useEffect(() => {
    if (!token || !isAdmin) return undefined;
    let active = true;
    api
      .get('/api/admin/bookings/pending')
      .then((data) => {
        if (!active) return;
        setBookings(data.bookings || []);
        setError('');
      })
      .catch((err) => active && setError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [token, isAdmin, reload]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);

  async function act(id, path, body) {
    setBusyId(id);
    setActionError('');
    try {
      await api.post(`/api/admin/bookings/${id}/${path}`, body);
      setBookings((list) => list.filter((b) => b.id !== id));
      refresh();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!bookings || !term) return bookings || [];
    return bookings.filter((b) =>
      [b.id, b.user?.name, b.user?.email, fmtItems(b.items)].some((v) => String(v || '').toLowerCase().includes(term)),
    );
  }, [bookings, search]);

  if (!token) return null;
  if (!isAdmin) {
    return (
      <EmptyState icon={ShieldCheck} title="For lab attendants only" message="This page is for the lab attendants who approve restricted-lab bookings.">
        <Link href="/" className={button.secondary}>
          Go to the overview
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="page-enter">
      <PageHeader
        title="Approvals"
        description={bookings ? `${bookings.length} restricted-lab ${bookings.length === 1 ? 'booking is' : 'bookings are'} waiting for a decision` : 'Restricted-lab bookings waiting for a decision'}
      >
        <SearchExpand value={search} onChange={setSearch} label="Search requests" placeholder="Student, email or lab" />
        <Link href="/admin/history" className={button.secondary}>
          <History size={16} strokeWidth={1.75} aria-hidden="true" />
          History
        </Link>
      </PageHeader>

      {actionError ? (
        <p role="alert" className="mb-4 rounded-card border border-bad/25 bg-bad-soft px-4 py-3 text-sm text-ink">
          {actionError}
        </p>
      ) : null}

      {error && !bookings ? (
        <ErrorState title="Could not load the requests" message={error} onRetry={refresh} />
      ) : (
        <Handoff ready={bookings !== null} skeleton={<QueueSkeleton />} label="Loading requests">
          {shown.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title={search ? 'No requests match' : 'Nothing waiting'}
              message={search ? 'Try another name, email or lab.' : 'New requests for restricted labs show up here.'}
            />
          ) : (
            <ul className="space-y-3">
              {shown.map((b) => (
                <Request
                  key={b.id}
                  booking={b}
                  busy={busyId === b.id}
                  onApprove={(id) => act(id, 'approve', {})}
                  onReject={(id, reason) => act(id, 'reject', { reason })}
                />
              ))}
            </ul>
          )}
        </Handoff>
      )}
    </div>
  );
}
