// Booking status as a small dot plus words, never colour alone.
const STATUS = {
  BOOKED: { label: 'Booked', dot: 'bg-ok', text: 'text-ok' },
  PENDING: { label: 'Pending approval', dot: 'bg-warn', text: 'text-warn' },
  WAITLISTED: { label: 'Waitlisted', dot: 'bg-info', text: 'text-info' },
  PROCESSING: { label: 'Processing', dot: 'bg-ink-3', text: 'text-ink-2' },
  REJECTED: { label: 'Rejected', dot: 'bg-bad', text: 'text-bad' },
  CANCELLED: { label: 'Cancelled', dot: 'bg-ink-3', text: 'text-ink-3' },
};

export function statusLabel(status) {
  return (STATUS[status] || { label: status }).label;
}

export default function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, dot: 'bg-ink-3', text: 'text-ink-2' };
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap text-sm font-medium ${s.text}`}>
      <span aria-hidden="true" className={`size-2 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}
