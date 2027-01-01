// Owner: M1 work, done by Talha Irfan (task 3.4).
// POST /api/claims  (AGENTS.md 5.6): a group declares the most of each equipment
// pool it may need between `start` and `end` (the Banker's "Max"). The core
// refuses a claim that is larger than the pool, smaller than what the group
// already holds, or that would make some slot unsafe. Accepted claims are saved,
// so core/sync.js can send them again after a restart.
import { Router } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler, notFound, validationError } from '../lib/errors.js';
import { validateBookingWindow } from './bookings.js';

const claimSchema = z.object({
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }),
  max: z.array(
    z.object({
      resourceId: z.number().int().positive(),
      units: z.number().int().positive(),
    }),
  ).min(1, 'Claim at least one equipment pool'),
}).strict();

// Plain-language text for the core's refusal reasons.
const REFUSAL_MESSAGES = {
  INSUFFICIENT_UNITS: 'That is more units than the pool has.',
  EXCEEDS_CLAIM: 'You already hold more units in this time than this claim allows. Claim at least what you hold.',
  UNSAFE_STATE: 'This claim could let the groups deadlock (Banker\u2019s algorithm), so it was refused. Try a smaller claim.',
  INVALID_RANGE: 'The claim\u2019s end must be after its start.',
};

export function claimsRouter({ prisma, sendToCore, coreTimeoutMs = 3000, now = () => Date.now() }) {
  const router = Router();

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.user?.id) throw new AppError('UNAUTHENTICATED', 401, 'Please log in');

      const parsed = claimSchema.safeParse(req.body);
      if (!parsed.success) {
        const details = parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));
        throw validationError(details[0]?.message || 'Invalid claim', details);
      }
      const { start, end, max } = parsed.data;
      const { slotStart, slotEnd } = validateBookingWindow(start, end, now());

      // Combine repeated pools, as the core would.
      const totals = new Map();
      for (const item of max) totals.set(item.resourceId, (totals.get(item.resourceId) || 0) + item.units);
      const items = [...totals.entries()].map(([resourceId, units]) => ({ resourceId, units }));

      const resources = await prisma.resource.findMany({
        where: { id: { in: items.map((i) => i.resourceId) } },
        select: { id: true, kind: true },
      });
      if (resources.length !== items.length) throw notFound('One or more pools do not exist');
      if (resources.some((r) => r.kind !== 'EQUIPMENT')) {
        throw validationError('Claims are only for equipment pools, not labs', [
          { field: 'max', message: 'Claims are only for equipment pools, not labs' },
        ]);
      }

      const reply = await sendToCore(
        'CLAIM',
        { groupId: String(req.user.id), slotStart, slotEnd, max: items },
        { timeoutMs: coreTimeoutMs },
      );

      if (!reply || reply.ok !== true) {
        const code = reply?.error?.code;
        if (code === 'BAD_REQUEST') throw validationError(reply.error.message || 'Invalid claim');
        if (code === 'UNKNOWN_RESOURCE') {
          throw new AppError('CORE_UNAVAILABLE', 503, 'The booking core has not loaded this pool yet');
        }
        throw new AppError('INTERNAL', 500, 'Unexpected reply from the booking core');
      }

      if (reply.status === 'REFUSED') {
        const message = REFUSAL_MESSAGES[reply.reason] || 'The claim was refused.';
        throw new AppError('CONFLICT', 409, message, [{ field: 'max', message: reply.reason || 'REFUSED' }]);
      }
      if (reply.status !== 'CLAIMED') {
        throw new AppError('INTERNAL', 500, 'The booking core returned an unknown claim status');
      }

      const claim = await prisma.claim.create({
        data: { userId: req.user.id, start: new Date(start), end: new Date(end), max: items },
      });

      return res.status(201).json({
        status: 'CLAIMED',
        claim: { id: claim.id, start: claim.start, end: claim.end, max: claim.max },
      });
    }),
  );

  return router;
}
