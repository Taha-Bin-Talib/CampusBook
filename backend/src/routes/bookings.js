import { Router } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler, notFound, validationError } from '../lib/errors.js';
import { SLOT_MS, EPOCH_MS, toSlot } from '../lib/slots.js';
import { promotedIds } from '../lib/promotions.js';

const bookingSchema = z.object({
  items: z.array(
    z.object({
      resourceId: z.number().int().positive(),
      units: z.number().int().positive(),
    }),
  ).min(1, 'At least one resource is required'),
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
  waitlist: z.boolean().optional().default(false),
}).strict();

// Bookings open up to 14 days ahead (AGENTS.md 5.1): today plus the next 13 days.
export const BOOKING_DAYS_AHEAD = 14;
const PKT_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function validateBookingWindow(start, end, nowMs = Date.now()) {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);

  if (endMs <= startMs) {
    throw validationError('Booking end must be after its start');
  }

  // Task 4.4: the API, not only the form, refuses slots that have already
  // started and slots past the 14-day window.
  if (startMs <= nowMs) {
    throw validationError('This time has already started. Pick a later slot.');
  }
  const todayStartPkt = Math.floor((nowMs + PKT_MS) / DAY_MS) * DAY_MS - PKT_MS;
  if (endMs > todayStartPkt + BOOKING_DAYS_AHEAD * DAY_MS) {
    throw validationError(`Bookings open up to ${BOOKING_DAYS_AHEAD} days ahead. Pick an earlier date.`);
  }

  if (
    (startMs - EPOCH_MS) % SLOT_MS !== 0 ||
    (endMs - EPOCH_MS) % SLOT_MS !== 0
  ) {
    throw validationError('Booking times must align with 30-minute slots');
  }

  const pktStart = new Date(startMs + 5 * 60 * 60 * 1000);
  const pktEnd = new Date(endMs + 5 * 60 * 60 * 1000);

  const sameDay =
    pktStart.getUTCFullYear() === pktEnd.getUTCFullYear() &&
    pktStart.getUTCMonth() === pktEnd.getUTCMonth() &&
    pktStart.getUTCDate() === pktEnd.getUTCDate();

  const startMinutes = pktStart.getUTCHours() * 60 + pktStart.getUTCMinutes();
  const endMinutes = pktEnd.getUTCHours() * 60 + pktEnd.getUTCMinutes();

  if (!sameDay || startMinutes < 480 || endMinutes > 1200) {
    throw validationError('Bookings must be within 08:00-20:00 Pakistan time on one day');
  }

  return {
    slotStart: toSlot(start),
    slotEnd: toSlot(end),
  };
}

function coreFailure(reply) {
  const code = reply?.error?.code;
  const message = reply?.error?.message || 'The booking core refused the request';

  if (code === 'BAD_REQUEST') {
    throw new AppError('VALIDATION_ERROR', 400, message);
  }

  if (code === 'UNKNOWN_RESOURCE') {
    throw new AppError('CORE_UNAVAILABLE', 503, 'The booking core has not loaded this resource');
  }

  throw new AppError('INTERNAL', 500, 'Unexpected reply from the booking core');
}

export function bookingsRouter({ prisma, sendToCore, coreTimeoutMs = 3000, now = () => Date.now(), expireStale }) {
  const router = Router();

  router.get(
    '/mine',
    asyncHandler(async (req, res) => {
      if (!req.user?.id) {
        throw new AppError('UNAUTHENTICATED', 401, 'Please log in');
      }
      // Close this and other requests whose time has come, so the list is current.
      if (expireStale) await expireStale();

      const bookings = await prisma.booking.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        include: {
          items: { include: { resource: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      return res.json({
        bookings: bookings.map((booking) => ({
          id: booking.id,
          status: booking.status,
          start: booking.start,
          end: booking.end,
          rejectReason: booking.rejectReason,
          items: booking.items.map((item) => ({
            resourceId: item.resourceId,
            resourceName: item.resource.name,
            units: item.units,
          })),
          user: booking.user,
        })),
      });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      if (!req.user?.id) {
        throw new AppError('UNAUTHENTICATED', 401, 'Please log in');
      }

      const bookingId = Number(req.params.id);

      if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        throw validationError('Booking ID must be a positive integer');
      }

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          items: { include: { resource: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      if (!booking) {
        throw notFound('Booking not found');
      }

      if (booking.userId !== req.user.id && req.user.role !== 'ADMIN') {
        throw new AppError('FORBIDDEN', 403, 'You cannot cancel another user booking');
      }

      if (booking.status === 'PROCESSING') {
        throw new AppError(
          'CONFLICT',
          409,
          'This booking is still being processed. Please try again shortly.',
        );
      }

      if (booking.status === 'CANCELLED' || booking.status === 'REJECTED') {
        throw new AppError('CONFLICT', 409, 'This booking is already closed');
      }

      const reply = await sendToCore(
        'CANCEL',
        { bookingId: booking.id },
        { timeoutMs: coreTimeoutMs },
      );

      if (!reply || reply.ok !== true) {
        if (reply?.error?.code === 'UNKNOWN_BOOKING') {
          throw notFound('Booking does not exist in the booking core');
        }
        coreFailure(reply);
      }

      if (reply.status !== 'CANCELLED') {
        throw new AppError('INTERNAL', 500, 'The booking core returned an unexpected cancellation response');
      }

      const updatedBooking = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: 'CANCELLED' },
        include: {
          items: { include: { resource: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      return res.json({
        booking: {
          id: updatedBooking.id,
          status: updatedBooking.status,
          start: updatedBooking.start,
          end: updatedBooking.end,
          rejectReason: updatedBooking.rejectReason,
          items: updatedBooking.items.map((item) => ({
            resourceId: item.resourceId,
            resourceName: item.resource.name,
            units: item.units,
          })),
          user: updatedBooking.user,
        },
        // Task 3.4: waitlisted bookings the core just granted (now BOOKED or PENDING).
        promoted: await promotedIds(prisma, reply.promoted),
      });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const parsed = bookingSchema.safeParse(req.body);

      if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));
        throw validationError(details[0]?.message || 'Invalid booking', details);
      }

      const { items, start, end, waitlist } = parsed.data;
      const { slotStart, slotEnd } = validateBookingWindow(start, end, now());

      if (!req.user?.id) {
        throw new AppError('UNAUTHENTICATED', 401, 'Please log in');
      }

      const resourceIds = [...new Set(items.map((item) => item.resourceId))];

      const resources = await prisma.resource.findMany({
        where: { id: { in: resourceIds } },
        select: { id: true, name: true, restricted: true },
      });

      if (resources.length !== resourceIds.length) {
        throw notFound('One or more requested resources do not exist');
      }

      const combinedItems = new Map();

      for (const item of items) {
        const previous = combinedItems.get(item.resourceId) || 0;
        combinedItems.set(item.resourceId, previous + item.units);
      }

      const normalizedItems = [...combinedItems.entries()].map(([resourceId, units]) => ({
        resourceId,
        units,
      }));

      const hasRestrictedResource = resources.some((resource) => resource.restricted);

      const booking = await prisma.booking.create({
        data: {
          userId: req.user.id,
          start: new Date(start),
          end: new Date(end),
          status: 'PROCESSING',
          items: {
            create: normalizedItems,
          },
        },
        include: {
          items: { include: { resource: true } },
          user: { select: { id: true, name: true, email: true } },
        },
      });

      let coreAccepted = false;

      try {
        const reply = await sendToCore(
          'BOOK',
          {
            bookingId: booking.id,
            groupId: String(req.user.id),
            slotStart,
            slotEnd,
            items: normalizedItems,
            waitlist,
          },
          { timeoutMs: coreTimeoutMs },
        );

        if (!reply || reply.ok !== true) {
          if (reply?.error?.code === 'REFUSED') {
            throw new AppError(
              'CONFLICT',
              409,
              reply.error.message || 'The requested booking is unavailable',
              [{ field: 'booking', message: reply.error.message || 'Booking refused' }],
            );
          }
          coreFailure(reply);
        }

        if (reply.status === 'REFUSED') {
          throw new AppError(
            'CONFLICT',
            409,
            reply.reason || 'The requested booking is unavailable',
            [{ field: 'booking', message: reply.reason || 'Booking refused' }],
          );
        }

        if (!['BOOKED', 'WAITLISTED'].includes(reply.status)) {
          throw new AppError('INTERNAL', 500, 'The booking core returned an unknown booking status');
        }

        coreAccepted = true;

        const status = reply.status === 'WAITLISTED'
          ? 'WAITLISTED'
          : (hasRestrictedResource ? 'PENDING' : 'BOOKED');

        let updatedBooking;
        try {
          // Only a booking that is still PROCESSING is written. A waitlisted one can
          // be promoted by someone else's cancellation before this line runs; then
          // the promotion has already set BOOKED or PENDING, and that must stay.
          updatedBooking = await prisma.booking.update({
            where: status === 'WAITLISTED' ? { id: booking.id, status: 'PROCESSING' } : { id: booking.id },
            data: { status },
            include: {
              items: { include: { resource: true } },
              user: { select: { id: true, name: true, email: true } },
            },
          });
        } catch (error) {
          if (error?.code !== 'P2025' || status !== 'WAITLISTED') throw error;
          updatedBooking = await prisma.booking.findUnique({
            where: { id: booking.id },
            include: {
              items: { include: { resource: true } },
              user: { select: { id: true, name: true, email: true } },
            },
          });
        }

        return res.status(201).json({
          booking: {
            id: updatedBooking.id,
            status: updatedBooking.status,
            start: updatedBooking.start,
            end: updatedBooking.end,
            rejectReason: updatedBooking.rejectReason,
            items: updatedBooking.items.map((item) => ({
              resourceId: item.resourceId,
              resourceName: item.resource.name,
              units: item.units,
            })),
            user: updatedBooking.user,
          },
        });
      } catch (error) {
        if (coreAccepted) {
          let rollbackSucceeded = false;

          try {
            const rollback = await sendToCore(
              'CANCEL',
              { bookingId: booking.id },
              { timeoutMs: coreTimeoutMs },
            );

            rollbackSucceeded = rollback?.ok === true
              && rollback.status === 'CANCELLED';
          } catch {
            rollbackSucceeded = false;
          }

          if (!rollbackSucceeded) {
            throw new AppError(
              'CORE_UNAVAILABLE',
              503,
              'Core accepted the booking, but rollback failed. The booking remains recorded for reconciliation.',
            );
          }
        }

        await prisma.booking.delete({ where: { id: booking.id } });
        throw error;
      }
    }),
  );

  return router;
}
