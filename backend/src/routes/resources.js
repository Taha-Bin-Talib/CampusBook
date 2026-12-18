import { Router } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler, notFound, validationError } from '../lib/errors.js';
import { addDays, bookableWindow, fromSlot, todayPkt, toSlot } from '../lib/slots.js';

const availabilityQuery = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'from must look like YYYY-MM-DD')
    .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'from is not a real date')
    .optional(),
  days: z.coerce.number().int().min(1, 'days must be at least 1').max(14, 'days can be at most 14').default(7),
});

// Turns a failed core reply ({ok:false,error:{...}}) into an AppError.
function coreFailure(reply) {
  const code = reply?.error?.code;
  const message = reply?.error?.message || 'The booking core refused the request';
  if (code === 'BAD_REQUEST') return new AppError('VALIDATION_ERROR', 400, message);
  if (code === 'UNKNOWN_RESOURCE') {
    return new AppError('CORE_UNAVAILABLE', 503, 'The booking core has not loaded this resource yet');
  }
  return new AppError('INTERNAL', 500, 'Unexpected reply from the booking core');
}

export function resourcesRouter({ prisma, sendToCore, coreTimeoutMs }) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const resources = await prisma.resource.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, name: true, kind: true, units: true, restricted: true, location: true },
      });
      res.json({ resources });
    }),
  );

  router.get(
    '/:id/availability',
    asyncHandler(async (req, res) => {
      if (!/^\d+$/.test(req.params.id)) throw validationError('resource id must be a whole number');
      const id = Number(req.params.id);

      const parsed = availabilityQuery.safeParse(req.query);
      if (!parsed.success) {
        const details = parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
        throw validationError(details[0].message, details);
      }
      const from = parsed.data.from ?? todayPkt();
      const { days } = parsed.data;

      const resource = await prisma.resource.findUnique({ where: { id } });
      if (!resource) throw notFound('Resource not found');

      // One QUERY per day, covering 08:00-20:00 PKT only, so night slots never appear.
      const perDay = [];
      for (let d = 0; d < days; d += 1) {
        const win = bookableWindow(addDays(from, d));
        perDay.push({ slotStart: toSlot(win.start), slotEnd: toSlot(win.end) });
      }
      const replies = await Promise.all(
        perDay.map((r) =>
          sendToCore('QUERY', { resourceId: id, slotStart: r.slotStart, slotEnd: r.slotEnd }, { timeoutMs: coreTimeoutMs }),
        ),
      );

      const slots = [];
      for (const reply of replies) {
        if (!reply || reply.ok !== true || !Array.isArray(reply.slots)) throw coreFailure(reply);
        for (const s of reply.slots) {
          slots.push({ start: fromSlot(s.slot), end: fromSlot(s.slot + 1), free: s.free });
        }
      }
      res.json({ resourceId: id, slots });
    }),
  );

  return router;
}
