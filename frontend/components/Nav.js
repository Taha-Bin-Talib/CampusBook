'use client';
// Top bar. Links depend on the saved session: guests see Log in and Sign up,
// users see their pages, and admins also see the admin pages.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { clearSession } from '@/lib/auth';
import { useSession } from '@/lib/useSession';

const USER_LINKS = [
  { href: '/calendar', label: 'Calendar' },
  { href: '/book', label: 'Book' },
  { href: '/my-bookings', label: 'My bookings' },
];
const ADMIN_LINKS = [
  { href: '/admin', label: 'Admin' },
  { href: '/admin/history', label: 'History' },
];
const GUEST_LINKS = [
  { href: '/login', label: 'Log in' },
  { href: '/signup', label: 'Sign up' },
];

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const { token, user } = useSession();
  const [open, setOpen] = useState(false);

  const loggedIn = Boolean(token);
  const isAdmin = loggedIn && user && user.role === 'ADMIN';
  const links = loggedIn ? [...USER_LINKS, ...(isAdmin ? ADMIN_LINKS : [])] : GUEST_LINKS;

  function logOut() {
    clearSession();
    setOpen(false);
    router.push('/login');
  }

  const linkClass = (href) =>
    `block rounded-md px-3 py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 md:py-2 ${
      pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))
        ? 'bg-indigo-50 text-indigo-900 underline'
        : 'text-slate-800 hover:bg-slate-100'
    }`;

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <Link
          href="/"
          className="rounded-md py-2 text-xl font-bold text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          CampusBook
        </Link>

        <button
          type="button"
          className="min-h-11 rounded-md border border-slate-300 px-3 py-2 font-medium text-slate-800 md:hidden"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Close menu' : 'Menu'}
        </button>

        <nav
          id="main-menu"
          aria-label="Main"
          className={`${open ? 'block' : 'hidden'} w-full md:flex md:w-auto md:items-center md:gap-1`}
        >
          <ul className="md:flex md:items-center md:gap-1">
            {links.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  className={linkClass(l.href)}
                  aria-current={pathname === l.href ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
          {loggedIn ? (
            <div className="mt-2 flex items-center gap-3 border-t border-slate-200 pt-2 md:mt-0 md:ml-2 md:border-t-0 md:pt-0">
              {user && user.name ? (
                <span className="text-slate-700">{user.name}</span>
              ) : null}
              <button
                type="button"
                onClick={logOut}
                className="min-h-11 rounded-md border border-slate-300 px-3 py-2 font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                Log out
              </button>
            </div>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
