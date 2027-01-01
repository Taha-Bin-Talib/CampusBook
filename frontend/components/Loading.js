// Generic loading state: a few skeleton lines instead of a spinner.
// role="status" lets screen readers announce it.
import { Skeleton } from '@/components/ui/Skeleton';

export default function Loading({ label = 'Loading' }) {
  return (
    <div role="status" className="space-y-3 py-6">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="mt-6 h-40 w-full" />
    </div>
  );
}
