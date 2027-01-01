// Plain-language text for the core's refusal codes. The API sends the code as
// the error message for a refused booking (409), for example "SLOT_TAKEN".
import { errorMessage } from './api';

const REASONS = {
  SLOT_TAKEN: 'This lab is already booked at that time. Pick another time, or turn on the waitlist and try again.',
  INSUFFICIENT_UNITS: 'Not enough units are free at that time. Ask for fewer, pick another time, or join the waitlist.',
  UNSAFE_STATE: 'Giving out these units now could leave groups stuck waiting on each other, so the request was refused. Try fewer units or another time.',
  EXCEEDS_CLAIM: 'This is more than your group claimed for that time.',
  INVALID_RANGE: 'The end time must be after the start time.',
  DUPLICATE_BOOKING_ID: 'This booking was already sent. Check My bookings.',
  WAITLIST_NOT_IMPLEMENTED: 'The waitlist is not available yet.',
};

export function refusalMessage(err) {
  const code = err && typeof err.message === 'string' ? err.message.trim() : '';
  return REASONS[code] || errorMessage(err);
}
