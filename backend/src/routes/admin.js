import { Router } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler, notFound, validationError } from '../lib/errors.js';
import { promotedIds } from '../lib/promotions.js';

const rejectSchema = z.object({
  reason: z.string().trim().min(1, 'A rejection reason is required').max(500),
}).strict();

function validId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw validationError('Booking ID must be a positive integer');
  }
  return id;
}

function coreFailure(reply) {
  if (reply?.error?.code === 'UNKNOWN_BOOKING') {
    throw notFound('Booking does not exist in the booking core');
  }

  throw new AppError(
    'CORE_UNAVAILABLE',
    503,
    reply?.error?.message || 'The booking core could not process the request',
  );
}

function bookingResponse(booking) {
  return {
    id: booking.id,
    status: booking.status,
    start: booking.start,
    end: booking.end,
    rejectReason: booking.rejectReason,
    createdAt: booking.createdAt,
    user: booking.user,
    items: booking.items.map((item) => ({
      resourceId: item.resourceId,
      resourceName: item.resource.name,
      units: item.units,
    })),
  };
}

const bookingInclude = {
  items: { include: { resource: true } },
  user: { select: { id: true, name: true, email: true } },
};

export function adminRouter({ prisma, sendToCore, coreTimeoutMs = 3000, now = () => Date.now(), expireStale }) {
  const router = Router();

  // Every admin endpoint requires an authenticated ADMIN user.
  router.use((req, _res, next) => {
    if (!req.user?.id) {
      return next(new AppError('UNAUTHENTICATED', 401, 'Please log in'));
    }

    if (req.user.role !== 'ADMIN') {
      return next(new AppError('FORBIDDEN', 403, 'Admin access required'));
    }

    next();
  });

  router.get(
    '/bookings/pending',
    asyncHandler(async (_req, res) => {
      // Close requests whose time has come before showing the queue.
      if (expireStale) await expireStale();
      const bookings = await prisma.booking.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        include: bookingInclude,
      });

      return res.json({ bookings: bookings.map(bookingResponse) });
    }),
  );

  router.post(
    '/bookings/:id/approve',
    asyncHandler(async (req, res) => {
      const id = validId(req.params.id);

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: bookingInclude,
      });

      if (!booking) throw notFound('Booking not found');

      if (booking.status !== 'PENDING') {
        throw new AppError('CONFLICT', 409, 'Only pending bookings can be approved');
      }

      if (new Date(booking.start).getTime() <= now()) {
        throw new AppError(
          'CONFLICT',
          409,
          'This booking has already started, so it can no longer be approved. It is closed automatically.',
        );
      }

      const updated = await prisma.booking.update({
        where: { id },
        data: { status: 'BOOKED' },
        include: bookingInclude,
      });

      return res.json({ booking: bookingResponse(updated) });
    }),
  );

  router.post(
    '/bookings/:id/reject',
    asyncHandler(async (req, res) => {
      const id = validId(req.params.id);
      const parsed = rejectSchema.safeParse(req.body);

      if (!parsed.success) {
        throw validationError(
          parsed.error.issues[0]?.message || 'Invalid rejection reason',
        );
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: bookingInclude,
      });

      if (!booking) throw notFound('Booking not found');

      if (booking.status !== 'PENDING') {
        throw new AppError('CONFLICT', 409, 'Only pending bookings can be rejected');
      }

      const reply = await sendToCore(
        'CANCEL',
        { bookingId: booking.id },
        { timeoutMs: coreTimeoutMs },
      );

      // A booking the core no longer holds (for example one whose time passed
      // before the last restart) has nothing to free, so it can still be rejected.
      const unknownToCore = reply?.ok !== true && reply?.error?.code === 'UNKNOWN_BOOKING';
      if (!unknownToCore && (!reply || reply.ok !== true || reply.status !== 'CANCELLED')) {
        coreFailure(reply);
      }

      const updated = await prisma.booking.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectReason: parsed.data.reason,
        },
        include: bookingInclude,
      });

      return res.json({
        booking: bookingResponse(updated),
        // Task 3.4: rejecting frees the slot, which may promote waitlisted bookings.
        promoted: unknownToCore ? [] : await promotedIds(prisma, reply.promoted),
      });
    }),
  );

  router.get(
    '/history',
    asyncHandler(async (req, res) => {
      const allowedStatuses = [
        'PROCESSING',
        'BOOKED',
        'PENDING',
        'WAITLISTED',
        'CANCELLED',
        'REJECTED',
      ];

      const status = req.query.status
        ? String(req.query.status).toUpperCase()
        : undefined;

      if (status && !allowedStatuses.includes(status)) {
        throw validationError('Invalid booking status filter');
      }

      const bookings = await prisma.booking.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: 'desc' },
        include: bookingInclude,
      });

      return res.json({ bookings: bookings.map(bookingResponse) });
    }),
  );

  router.get(
    '/history/export',
    asyncHandler(async (req, res) => {
      const allowedStatuses = [
        'PROCESSING',
        'BOOKED',
        'PENDING',
        'WAITLISTED',
        'CANCELLED',
        'REJECTED',
      ];

      const status = req.query.status
        ? String(req.query.status).toUpperCase()
        : undefined;

      if (status && !allowedStatuses.includes(status)) {
        throw validationError('Invalid booking status filter');
      }

      const bookings = await prisma.booking.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: 'desc' },
        include: bookingInclude,
      });

      const escapeCsv = (value) => {
        const text = String(value ?? '');
        return `"${text.replaceAll('"', '""')}"`;
      };

      const rows = [
        [
          'Booking ID',
          'User ID',
          'User Name',
          'User Email',
          'Resources',
          'Units',
          'Start',
          'End',
          'Status',
          'Rejection Reason',
          'Created At',
        ],
        ...bookings.map((booking) => [
          booking.id,
          booking.userId,
          booking.user?.name,
          booking.user?.email,
          booking.items.map((item) => item.resource.name).join('; '),
          booking.items.reduce((total, item) => total + item.units, 0),
          booking.start?.toISOString(),
          booking.end?.toISOString(),
          booking.status,
          booking.rejectReason,
          booking.createdAt?.toISOString(),
        ]),
      ];

      const csv = '\uFEFF' + rows
        .map((row) => row.map(escapeCsv).join(','))
        .join('\r\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="campusbook-booking-history.csv"',
      );

      return res.send(csv);
    }),
  );

  return router;
}
