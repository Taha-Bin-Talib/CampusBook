import { describe, expect, test } from '@jest/globals';
import { addDays, bookableWindow, fromSlot, todayPkt, toSlot } from '../src/lib/slots.js';

describe('slots', () => {
  test('slot 0 is 2026-01-01T00:00:00Z and each slot is 30 minutes', () => {
    expect(toSlot('2026-01-01T00:00:00Z')).toBe(0);
    expect(toSlot('2026-01-01T00:29:59Z')).toBe(0);
    expect(toSlot('2026-01-01T00:30:00Z')).toBe(1);
    expect(toSlot('2026-01-02T00:00:00Z')).toBe(48);
  });

  test('fromSlot is the inverse of toSlot', () => {
    expect(fromSlot(0)).toBe('2026-01-01T00:00:00.000Z');
    expect(fromSlot(1)).toBe('2026-01-01T00:30:00.000Z');
    for (const n of [0, 7, 48, 16900]) expect(toSlot(fromSlot(n))).toBe(n);
  });

  test('toSlot rejects a bad date', () => {
    expect(() => toSlot('not a date')).toThrow(TypeError);
  });

  test('bookable window is 08:00 to 20:00 Pakistan time (03:00Z to 15:00Z)', () => {
    const w = bookableWindow('2026-01-05');
    expect(w.start).toBe('2026-01-05T03:00:00.000Z');
    expect(w.end).toBe('2026-01-05T15:00:00.000Z');
    expect(toSlot(w.end) - toSlot(w.start)).toBe(24);
  });

  test('todayPkt rolls over at midnight Pakistan time, not UTC', () => {
    expect(todayPkt(Date.parse('2026-01-05T18:59:00Z'))).toBe('2026-01-05');
    expect(todayPkt(Date.parse('2026-01-05T19:00:00Z'))).toBe('2026-01-06');
  });

  test('addDays crosses month ends', () => {
    expect(addDays('2026-01-30', 3)).toBe('2026-02-02');
  });
});
