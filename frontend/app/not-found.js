import { Compass } from 'lucide-react';
import Link from 'next/link';
import EmptyState from '@/components/EmptyState';
import { button } from '@/lib/ui';

export default function NotFound() {
  return (
    <div className="page-enter py-8">
      <EmptyState icon={Compass} title="Page not found" message="This page does not exist. It may have moved.">
        <Link href="/" className={button.secondary}>
          Go to the overview
        </Link>
      </EmptyState>
    </div>
  );
}
