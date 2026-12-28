'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/useSession';
import FormField from '@/components/FormField';
import Loading from '@/components/Loading';
import ErrorState from '@/components/ErrorState';
import EmptyState from '@/components/EmptyState';

const inputClass =
  'mt-1 block min-h-11 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

function todayInPakistan() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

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

function statusMessage(status) {
  const messages = {
    BOOKED: 'Your booking has been confirmed.',
    PENDING: 'Your booking is waiting for admin approval.',
    WAITLISTED: 'You have been added to the waitlist.',
  };

  return messages[status] || `Booking status: ${status}`;
}

function statusStyle(status) {
  if (status === 'BOOKED') return 'border-green-300 bg-green-50 text-green-900';
  if (status === 'PENDING') return 'border-amber-300 bg-amber-50 text-amber-900';
  if (status === 'WAITLISTED') return 'border-blue-300 bg-blue-50 text-blue-900';
  return 'border-slate-300 bg-slate-50 text-slate-900';
}

export default function BookPage() {
  const { token } = useSession();

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState(null);

  const [resourceId, setResourceId] = useState('');
  const [units, setUnits] = useState('1');
  const [date, setDate] = useState(() => todayInPakistan());
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('09:00');
  const [waitlist, setWaitlist] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadResources() {
      try {
        const data = await api.get('/api/resources');
        if (!active) return;

        setResources(data.resources || []);

        if (data.resources?.length) {
          setResourceId(String(data.resources[0].id));
        }
      } catch (err) {
        if (active) setLoadError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadResources();

    return () => {
      active = false;
    };
  }, []);

  const selectedResource = resources.find(
    (resource) => String(resource.id) === resourceId,
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setResult(null);

    if (!selectedResource) {
      setFormError('Please select a resource.');
      return;
    }

    if (Number(units) < 1 || Number(units) > selectedResource.units) {
      setFormError(`Choose between 1 and ${selectedResource.units} units.`);
      return;
    }

    if (!date || !startTime || !endTime || endTime <= startTime) {
      setFormError('End time must be later than start time.');
      return;
    }

    setSubmitting(true);

    try {
      const data = await api.post('/api/bookings', {
        items: [{
          resourceId: selectedResource.id,
          units: Number(units),
        }],
        start: toPakistanIso(date, startTime),
        end: toPakistanIso(date, endTime),
        waitlist,
      });

      const booking = data.booking || data;
      setResult({
        status: booking.status,
        id: booking.id,
        message: statusMessage(booking.status),
      });
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <section className="mx-auto max-w-2xl py-10">
        <EmptyState
          title="Log in to make a booking"
          message="You need to be signed in before booking labs or equipment."
        >
          <Link
            href="/login"
            className="min-h-11 rounded-md bg-indigo-700 px-5 py-3 font-medium text-white hover:bg-indigo-800"
          >
            Log in
          </Link>
        </EmptyState>
      </section>
    );
  }

  if (loading) return <Loading label="Loading available resources..." />;

  if (loadError) {
    return (
      <ErrorState
        title="Could not load resources"
        message={loadError}
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!resources.length) {
    return (
      <EmptyState
        title="No resources available"
        message="There are currently no labs or equipment available for booking."
      />
    );
  }

  return (
    <section className="mx-auto max-w-2xl py-8">
      <h1 className="text-3xl font-bold text-slate-900">Book a resource</h1>
      <p className="mt-2 text-slate-600">
        Choose a lab or equipment and select your preferred booking slot.
        Bookings are available from 08:00 to 20:00 Pakistan time.
      </p>

      {result && (
        <div
          role="status"
          className={`mt-6 rounded-lg border p-4 ${statusStyle(result.status)}`}
        >
          <h2 className="font-semibold">{result.message}</h2>
          {result.id && <p className="mt-1 text-sm">Booking ID: {result.id}</p>}
          <p className="mt-2 text-sm">
            Your booking request has been submitted successfully.
          </p>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="mt-6 space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div>
          <label htmlFor="resource" className="block font-medium text-slate-900">
            Lab or equipment
          </label>
          <select
            id="resource"
            value={resourceId}
            onChange={(event) => {
              setResourceId(event.target.value);
              setUnits('1');
            }}
            className={inputClass}
            required
          >
            {resources.map((resource) => (
              <option key={resource.id} value={resource.id}>
                {resource.name} ({resource.kind})
                {resource.restricted ? ' — Requires approval' : ''}
              </option>
            ))}
          </select>
          {selectedResource && (
            <p className="mt-1 text-sm text-slate-600">
              {selectedResource.location || 'Location not specified'} ·
              {' '}{selectedResource.units} unit(s) available in total
              {selectedResource.restricted ? ' · Admin approval required' : ''}
            </p>
          )}
        </div>

        <FormField
          id="units"
          label="Number of units"
          type="number"
          min="1"
          max={selectedResource?.units || 1}
          value={units}
          onChange={(event) => setUnits(event.target.value)}
          required
        />

        <FormField
          id="booking-date"
          label="Booking date"
          type="date"
          min={todayInPakistan()}
          value={date}
          onChange={(event) => setDate(event.target.value)}
          required
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="start-time" className="block font-medium text-slate-900">
              Start time
            </label>
            <select
              id="start-time"
              value={startTime}
              onChange={(event) => {
                setStartTime(event.target.value);
                if (endTime <= event.target.value) {
                  const next = TIMES.find((time) => time > event.target.value);
                  if (next) setEndTime(next);
                }
              }}
              className={inputClass}
              required
            >
              {TIMES.filter((time) => time < '20:00').map((time) => (
                <option key={time} value={time}>{time}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="end-time" className="block font-medium text-slate-900">
              End time
            </label>
            <select
              id="end-time"
              value={endTime}
              onChange={(event) => setEndTime(event.target.value)}
              className={inputClass}
              required
            >
              {TIMES.filter((time) => time > startTime).map((time) => (
                <option key={time} value={time}>{time}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-md border border-slate-200 p-3">
          <input
            type="checkbox"
            checked={waitlist}
            onChange={(event) => setWaitlist(event.target.checked)}
            className="mt-1 h-4 w-4 accent-indigo-700"
          />
          <span>
            <span className="block font-medium text-slate-900">
              Join waitlist if the slot is unavailable
            </span>
            <span className="mt-1 block text-sm text-slate-600">
              If the requested slot cannot be booked, ask to be placed on the waitlist.
            </span>
          </span>
        </label>

        {formError && (
          <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-11 w-full rounded-md bg-indigo-700 px-5 py-3 font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {submitting ? 'Submitting booking...' : 'Submit booking'}
        </button>
      </form>
    </section>
  );
}
