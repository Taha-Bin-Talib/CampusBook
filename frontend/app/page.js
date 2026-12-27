'use client';
import Link from 'next/link';
import { useSession } from '@/lib/useSession';

const buttonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md px-5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

export default function HomePage() {
  const { token } = useSession();
  return (
    <section className="py-6">
      <h1 className="text-3xl font-bold text-slate-900">Book labs and equipment</h1>
      <p className="mt-3 max-w-xl text-lg text-slate-700">
        See which SST labs and equipment are free, book a slot, and never worry about a double
        booking.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        {token ? (
          <Link href="/calendar" className={`${buttonClass} bg-indigo-700 text-white hover:bg-indigo-800`}>
            Open the calendar
          </Link>
        ) : (
          <>
            <Link href="/login" className={`${buttonClass} bg-indigo-700 text-white hover:bg-indigo-800`}>
              Log in
            </Link>
            <Link href="/signup" className={`${buttonClass} border border-slate-300 bg-white text-slate-900 hover:bg-slate-100`}>
              Sign up
            </Link>
          </>
        )}
      </div>
    </section>
  );
}
