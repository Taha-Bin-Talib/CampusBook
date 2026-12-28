import Link from 'next/link';
import EmptyState from '@/components/EmptyState';

export default function NotFound() {
  return (
    <EmptyState title="Page not found" message="The page you asked for does not exist.">
      <Link
        href="/"
        className="inline-flex min-h-11 items-center rounded-md bg-indigo-700 px-5 py-2 font-medium text-white hover:bg-indigo-800"
      >
        Go to the home page
      </Link>
    </EmptyState>
  );
}
