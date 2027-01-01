// Log in and sign up: the form on a quiet canvas, with the product's week view
// on a navy panel beside it on wide screens.
import Link from 'next/link';
import Logo from '@/components/Logo';
import TimetablePreview from '@/components/TimetablePreview';

export default function AuthLayout({ title, description, children }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-4 py-6 sm:px-10">
        <Link href="/" className="self-start rounded-control">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12 page-enter">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          {description ? <p className="mt-1.5 text-sm text-ink-2">{description}</p> : null}
          {children}
        </div>
        <p className="text-xs text-ink-3">UMT · School of Systems and Technology</p>
      </div>
      <aside className="on-navy relative hidden flex-col justify-center overflow-hidden bg-navy px-12 py-16 lg:flex" aria-hidden="true">
        <p className="max-w-md text-2xl font-semibold leading-snug text-navy-ink">
          Every lab and kit, every 30-minute slot, on one timetable.
        </p>
        <p className="mt-3 max-w-md text-sm leading-6 text-navy-ink-2">
          Taken slots are crossed out, yours are marked, and a full slot can still become yours from the waitlist.
        </p>
        <div className="mt-10 max-w-lg">
          <TimetablePreview />
        </div>
      </aside>
    </div>
  );
}
