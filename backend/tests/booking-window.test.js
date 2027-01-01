// Owner: M1 (task 4.4). The API refuses slots that have already started and
// slots past the 14-day window (AGENTS.md 5.1), not only the booking form.
import { describe, expect, jest, test } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { validateBookingWindow } from '../src/routes/bookings.js';

// "Now" is Friday 1 Jan 2027, 18:40 Pakistan time (13:40 UTC).
const NOW = Date.parse('2027-01-01T13:40:00.000Z');
const pkt = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:00`).toISOString();

describe('validateBookingWindow: past and 14 days ahead', () => {
  test('a slot later today is fine', () => {
    expect(() => validateBookingWindow(pkt('2027-01-01', '19:00'), pkt('2027-01-01', '19:30'), NOW)).not.toThrow();
  });

  test('a slot that already ended is refused', () => {
    expect(() => validateBookingWindow(pkt('2027-01-01', '09:00'), pkt('2027-01-01', '10:00'), NOW)).toThrow(/already started/);
  });

  test('the slot in progress (18:30-19:00) is refused', () => {
    expect(() => validateBookingWindow(pkt('2027-01-01', '18:30'), pkt('2027-01-01', '19:00'), NOW)).toThrow(/already started/);
  });

  test('the 14th day (today + 13) is the last bookable day', () => {
    expect(() => validateBookingWindow(pkt('2027-01-14', '19:00'), pkt('2027-01-14', '20:00'), NOW)).not.toThrow();
  });

  test('the 15th day is refused', () => {
    expect(() => validateBookingWindow(pkt('2027-01-15', '08:00'), pkt('2027-01-15', '09:00'), NOW)).toThrow(/14 days ahead/);
  });

  test('the old rules still apply: 08:00-20:00 on one day, 30-minute steps', () => {
    expect(() => validateBookingWindow(pkt('2027-01-04', '07:30'), pkt('2027-01-04', '08:30'), NOW)).toThrow(/08:00-20:00/);
    expect(() => validateBookingWindow(pkt('2027-01-04', '10:10'), pkt('2027-01-04', '11:00'), NOW)).toThrow(/30-minute/);
  });
});

describe('the routes use the same rules', () => {
  const app = () => {
    const core = jest.fn();
    return {
      core,
      app: createApp({
        now: () => NOW,
        prisma: { resource: { findMany: jest.fn(async () => [{ id: 1, kind: 'LAB', units: 1, restricted: false }]) } },
        sendToCore: core,
        requireAuth: (req, _res, next) => {
          req.user = { id: 7, role: 'USER' };
          next();
        },
      }),
    };
  };

  test('POST /api/bookings for yesterday returns 400 and never reaches the core', async () => {
    const { app: a, core } = app();
    const res = await request(a)
      .post('/api/bookings')
      .send({ items: [{ resourceId: 1, units: 1 }], start: pkt('2026-12-31', '10:00'), end: pkt('2026-12-31', '11:00') });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toMatch(/already started/);
    expect(core).not.toHaveBeenCalled();
  });

  test('POST /api/claims three weeks ahead returns 400', async () => {
    const { app: a, core } = app();
    const res = await request(a)
      .post('/api/claims')
      .send({ start: pkt('2027-01-22', '10:00'), end: pkt('2027-01-22', '11:00'), max: [{ resourceId: 1, units: 1 }] });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/14 days ahead/);
    expect(core).not.toHaveBeenCalled();
  });
});
