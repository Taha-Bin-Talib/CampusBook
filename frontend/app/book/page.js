'use client';
// Booking form (task 3.3, restyled). Opens pre-filled when you pick a free slot
// in the calendar (/book?resourceId=…&start=…&end=…).
import { ArrowRight, CalendarCheck, Clock3, MapPin } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import ErrorState from '@/components/ErrorState';
import EmptyState from '@/components/EmptyState';
import PageHeader from '@/components/PageHeader';
import { Handoff, Skeleton } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import Switch from '@/components/ui/Switch';
import { api, errorMessage } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { pktDateKey, pktTime, todayPkt } from '@/lib/calendar';
import { fmtRange } from '@/lib/format';
import { refusalMessage } from '@/lib/reasons';
import { button, card, input, label as labelClass } from '@/lib/ui';
import { useSession } from '@/lib/useSession';

function makeTimes() {
  const times = [];
  for (let hour = 8; hour <= 20; hour += 1) {
    for (const minute of ['00', '30']) {
      if (hour === 20 && minute === '30') continue;
      times.push(`${String(hour).padStart(2, '0')}:${minute}`);
    }
  }
  return times;
}
const TIMES = makeTimes();

function toPakistanIso(date, time) {
  return new Date(`${date}T${time}:00+05:00`).toISOString();
}

// The first slot that can still be booked: the next half hour today, or
// tomorrow at 08:00 once today is over.
function firstFreeDefault() {
  const now = Date.now();
  const today = todayPkt(now);
  const t = pktTime(new Date(now).toISOString());
  const next = TIMES.find((x) => x > t && x < '20:00');
  if (next && TIMES.indexOf(next) + 2 < TIMES.length) {
    return { date: today, start: next, end: TIMES[TIMES.indexOf(next) + 2] };
  }
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return { date: tomorrow, start: '08:00', end: '09:00' };
}

function minutesBetween(a, b) {
  const [ah, am] = a.split(':').map(Number);
  const [bh, bm] = b.split(':').map(Number);
  return bh * 60 + bm - (ah * 60 + am);
}

function duration(a, b) {
  const m = minutesBetween(a, b);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h ? `${h} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
}

const RESULT_TEXT = {
  BOOKED: 'The slot is yours.',
  PENDING: 'A lab attendant needs to approve this booking. You will see the decision in My bookings.',
  WAITLISTED: 'The slot is full, so you are on the waitlist. If it frees up, it becomes yours automatically.',
};

function FormSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className={`${card} space-y-5 p-6`}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-10 w-40" />
      </div>
      <Skeleton className="h-56 w-full rounded-card" />
    </div>
  );
}

function BookForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { token } = useSession();

  const [resources, setResources] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState(null);

  // Pre-fill from the calendar link, if there is one.
  const qStart = params.get('start');
  const qEnd = params.get('end');
  const [resourceId, setResourceId] = useState(params.get('resourceId') || '');
  const [units, setUnits] = useState('1');
  const [initial] = useState(firstFreeDefault);
  const [date, setDate] = useState(() => (qStart ? pktDateKey(qStart) : initial.date));
  const [startTime, setStartTime] = useState(() => (qStart ? pktTime(qStart) : initial.start));
  const [endTime, setEndTime] = useState(() => (qEnd ? pktTime(qEnd) : initial.end));
  const [waitlist, setWaitlist] = useState(false);

  useEffect(() => {
    requireAuth(router);
  }, [router]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    api
      .get('/api/resources')
      .then((data) => {
        if (!active) return;
        const list = data.resources || [];
        setResources(list);
        setLoadError('');
        setResourceId((id) => (list.some((r) => String(r.id) === id) ? id : list[0] ? String(list[0].id) : ''));
      })
      .catch((err) => active && setLoadError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [token, reload]);

  const selected = resources?.find((r) => String(r.id) === resourceId);
  const isLab = selected?.kind === 'LAB';

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setResult(null);

    if (!selected) return setFormError('Choose a lab or equipment.');
    const n = isLab ? 1 : Number(units);
    if (!Number.isInteger(n) || n < 1 || n > selected.units) {
      return setFormError(`Choose between 1 and ${selected.units} units.`);
    }
    if (!date || endTime <= startTime) return setFormError('The end time must be after the start time.');

    setSubmitting(true);
    try {
      const data = await api.post('/api/bookings', {
        items: [{ resourceId: selected.id, units: n }],
        start: toPakistanIso(date, startTime),
        end: toPakistanIso(date, endTime),
        waitlist,
      });
      setResult(data.booking || data);
    } catch (err) {
      if (err && err.status === 401) return router.replace('/login?next=%2Fbook');
      setFormError(refusalMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) return null;
  if (loadError) {
    return <ErrorState title="Could not load the labs and equipment" message={loadError} onRetry={() => setReload((n) => n + 1)} />;
  }
  if (resources && resources.length === 0) {
    return <EmptyState title="Nothing to book yet" message="There are no labs or equipment to book at the moment." />;
  }

  const labs = resources?.filter((r) => r.kind === 'LAB') || [];
  const equipment = resources?.filter((r) => r.kind === 'EQUIPMENT') || [];
  const validTime = endTime > startTime;

  return (
    <Handoff ready={Boolean(resources)} skeleton={<FormSkeleton />} label="Loading the booking form">
      {result ? (
        <div role="status" className={`${card} mb-6 flex flex-wrap items-center justify-between gap-4 p-5`}>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok">
              <CalendarCheck size={18} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold text-ink">Booking #{result.id}</p>
                <StatusBadge status={result.status} />
              </div>
              <p className="mt-0.5 text-sm text-ink-2">{RESULT_TEXT[result.status] || 'Your request was sent.'}</p>
            </div>
          </div>
          <Link href="/my-bookings" className={button.secondary}>
            Open My bookings
            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form onSubmit={handleSubmit} noValidate className={`${card} space-y-5 p-5 sm:p-6`}>
          <div>
            <label htmlFor="resource" className={labelClass}>
              Lab or equipment
            </label>
            <select
              id="resource"
              value={resourceId}
              onChange={(e) => {
                setResourceId(e.target.value);
                setUnits('1');
              }}
              className={`${input} mt-1.5`}
            >
              <optgroup label="Labs">
                {labs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.restricted ? ' (needs approval)' : ''}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Equipment">
                {equipment.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.units} in the pool)
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className={`grid gap-4 ${isLab ? 'sm:grid-cols-1' : 'sm:grid-cols-[1fr_140px]'}`}>
            <div>
              <label htmlFor="booking-date" className={labelClass}>
                Date
              </label>
              <input
                id="booking-date"
                type="date"
                min={todayPkt()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${input} mt-1.5`}
              />
            </div>
            {!isLab ? (
              <div>
                <label htmlFor="units" className={labelClass}>
                  Units
                </label>
                <input
                  id="units"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={selected?.units || 1}
                  value={units}
                  onChange={(e) => setUnits(e.target.value)}
                  className={`${input} mt-1.5 tabular-nums`}
                />
              </div>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="start-time" className={labelClass}>
                From
              </label>
              <select
                id="start-time"
                value={startTime}
                onChange={(e) => {
                  const v = e.target.value;
                  setStartTime(v);
                  if (endTime <= v) setEndTime(TIMES.find((t) => t > v) || endTime);
                }}
                className={`${input} mt-1.5 tabular-nums`}
              >
                {TIMES.filter((t) => t < '20:00').map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="end-time" className={labelClass}>
                Until
              </label>
              <select id="end-time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={`${input} mt-1.5 tabular-nums`}>
                {TIMES.filter((t) => t > startTime).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Switch
            checked={waitlist}
            onChange={setWaitlist}
            label="Join the waitlist if the slot is full"
            description="If someone cancels, the slot becomes yours automatically."
          />

          {formError ? (
            <p role="alert" className="rounded-control border border-bad/25 bg-bad-soft px-3 py-2.5 text-sm text-ink">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="submit" disabled={submitting} className={button.primary}>
              {submitting ? 'Booking' : selected?.restricted ? 'Request booking' : 'Book slot'}
            </button>
            <Link href="/calendar" className={button.quiet}>
              Open the calendar
            </Link>
          </div>
        </form>

        <aside className={`${card} p-5`} aria-label="Summary">
          <p className="text-xs font-medium text-ink-3">Summary</p>
          <p className="mt-2 text-lg font-semibold text-ink">
            {selected ? selected.name : '—'}
            {!isLab && selected ? <span className="font-normal text-ink-2"> × {units || 1}</span> : null}
          </p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <dt className="sr-only">When</dt>
              <Clock3 size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
              <dd className="tabular-nums text-ink">
                {validTime && date ? fmtRange(toPakistanIso(date, startTime), toPakistanIso(date, endTime)) : 'Choose a time'}
                {validTime ? <span className="block text-ink-3">{duration(startTime, endTime)}</span> : null}
              </dd>
            </div>
            {selected?.location ? (
              <div className="flex items-start gap-3">
                <dt className="sr-only">Where</dt>
                <MapPin size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
                <dd className="text-ink">{selected.location}</dd>
              </div>
            ) : null}
          </dl>
          {selected?.restricted ? (
            <p className="mt-4 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
              This lab needs a lab attendant’s approval before it is yours.
            </p>
          ) : null}
          <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-ink-3">
            Bookings are 30-minute slots between 08:00 and 20:00 Pakistan time, up to 14 days ahead.
          </p>
        </aside>
      </div>
    </Handoff>
  );
}

export default function BookPage() {
  return (
    <div className="page-enter">
      <PageHeader title="Book a lab or equipment" description="Choose what you need and when. The core checks every slot, so nothing is ever double booked." />
      <Suspense fallback={<FormSkeleton />}>
        <BookForm />
      </Suspense>
    </div>
  );
}
