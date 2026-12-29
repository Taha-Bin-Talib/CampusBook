// Owner: M1 work, done by Talha Irfan (task 3.4).
// When the core cancels a booking it may book waitlisted requests that now fit
// and lists their ids in `promoted`. This writes that result to the database:
// a promoted booking becomes BOOKED, or PENDING if it includes a restricted lab
// (a lab attendant still has to approve it).
//
// Only bookings that are still WAITLISTED (or PROCESSING, if the POST that put
// them on the waitlist has not finished writing yet) are changed, so a booking
// that was closed in the meantime is never reopened.
export async function applyPromotions(prisma, promotedIds) {
  const ids = (Array.isArray(promotedIds) ? promotedIds : [])
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0) return [];

  const waiting = await prisma.booking.findMany({
    where: { id: { in: ids }, status: { in: ['WAITLISTED', 'PROCESSING'] } },
    include: { items: { include: { resource: true } } },
  });

  const updated = [];
  for (const booking of waiting) {
    const restricted = booking.items.some((item) => item.resource?.restricted);
    const status = restricted ? 'PENDING' : 'BOOKED';
    await prisma.booking.update({ where: { id: booking.id }, data: { status } });
    updated.push({ id: booking.id, status });
  }
  return updated;
}

// For the routes: apply the promotions and return the ids, as AGENTS.md 5.6 says
// (`{ booking, promoted: [ids] }`).
export async function promotedIds(prisma, promoted) {
  const ids = Array.isArray(promoted) ? promoted : [];
  await applyPromotions(prisma, ids);
  return ids;
}
