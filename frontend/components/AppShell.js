'use client';
// The frame around every page.
//  - Signed-in pages: a navy sidebar (the 30% of the 60-30-10 rule) and a quiet
//    top bar with today's date, the Pakistan-time clock and the user menu.
//  - Log in and sign up: their own full-screen layout (no shell).
//  - The home page: a landing page for guests, the overview once signed in.
// The shell is chosen by route, not by the saved session, so a signed-in page
// never flashes the guest layout while the session is read.
import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ClipboardList,
  History,
  House,
  LogOut,
  Menu as MenuIcon,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import Logo, { LogoMark } from '@/components/Logo';
import Menu from '@/components/ui/Menu';
import { clearSession } from '@/lib/auth';
import { useSession } from '@/lib/useSession';

const STUDENT = [
  { href: '/', label: 'Overview', icon: House },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/book', label: 'Book', icon: CalendarPlus },
  { href: '/my-bookings', label: 'My bookings', icon: ClipboardList },
];
const ADMIN = [
  { href: '/admin', label: 'Approvals', icon: ShieldCheck },
  { href: '/admin/history', label: 'History', icon: History },
];
const BARE = ['/login', '/signup'];

const noop = () => () => {};
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

function isActive(pathname, href) {
  if (href === '/') return pathname === '/';
  if (href === '/admin') return pathname === '/admin';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || '?').toUpperCase() + (parts[1]?.[0] || '').toUpperCase();
}

// Sidebar links with an orange marker that glides to the active one
// (transform only; every row has the same height).
function SideNav({ pathname, groups }) {
  const listRef = useRef(null);
  const [marker, setMarker] = useState(null);

  useLayoutEffect(() => {
    const nav = listRef.current;
    if (!nav) return undefined;
    const measure = () => {
      const el = nav.querySelector('[aria-current="page"]');
      // offsetTop is relative to the nav (the marker's positioned parent).
      setMarker((m) => ({ y: el ? el.offsetTop : null, ready: Boolean(m) }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [pathname]);

  return (
    <nav aria-label="Main" ref={listRef} className="relative flex-1 px-3">
      {marker && marker.y !== null ? (
        <span
          aria-hidden="true"
          className={`absolute left-0 top-0 h-9 w-[3px] rounded-r-full bg-accent-bright ${
            marker.ready ? 'transition-transform duration-[var(--dur-glide)] ease-out' : ''
          }`}
          style={{ transform: `translateY(${marker.y}px)` }}
        />
      ) : null}
      {groups.map((g) => (
        <div key={g.title} className="mt-6 first:mt-0">
          <p className="px-3 pb-2 text-xs font-medium text-navy-ink-2/80">{g.title}</p>
          <ul className="space-y-0.5">
            {g.links.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex h-9 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors duration-[var(--dur-fast)] ${
                      active ? 'bg-navy-2 text-navy-ink' : 'text-navy-ink-2 hover:bg-navy-2/60 hover:text-navy-ink'
                    }`}
                  >
                    <Icon size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

// Live date and Pakistan-time clock for the top bar.
function NowPkt() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 15000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  if (!now) return <span className="h-5" />;
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'long', day: 'numeric', month: 'long' }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return (
    <span className="flex items-center gap-2 text-sm text-ink-2">
      <span>{date}</span>
      <span aria-hidden="true" className="text-ink-3">·</span>
      <span className="tabular-nums text-ink">{time}</span>
      <span className="text-ink-3">PKT</span>
    </span>
  );
}

function UserMenu({ user, onLogOut }) {
  const name = user?.name || 'Account';
  return (
    <Menu
      label="Account"
      align="end"
      header={
        <div className="mb-1 border-b border-line px-2.5 pb-2.5 pt-1.5">
          <p className="text-sm font-medium text-ink">{name}</p>
          <p className="text-xs text-ink-3">{user?.email || (user?.role === 'ADMIN' ? 'Lab attendant' : 'Student')}</p>
        </div>
      }
      items={[{ label: 'Log out', icon: LogOut, onSelect: onLogOut, tone: 'danger' }]}
      trigger={(props, open) => (
        <button
          type="button"
          {...props}
          className="flex h-10 items-center gap-2 rounded-full pl-1 pr-2 transition-colors duration-[var(--dur-fast)] hover:bg-sunken"
        >
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-navy-ink">
            {initials(name)}
          </span>
          <span className="sr-only">Account menu for {name}</span>
          <ChevronDown
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className={`text-ink-2 transition-transform duration-[var(--dur-base)] ${open ? 'rotate-180' : ''}`}
          />
        </button>
      )}
    />
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const hydrated = useHydrated();
  const { token, user } = useSession();

  if (BARE.includes(pathname)) return <main id="main">{children}</main>;

  // The home page is a landing page for guests.
  if (pathname === '/' && (!hydrated || !token)) {
    return hydrated ? <main id="main">{children}</main> : <div className="min-h-screen" />;
  }

  const isAdmin = user?.role === 'ADMIN';
  const groups = [{ title: 'Booking', links: STUDENT }, ...(isAdmin ? [{ title: 'Lab attendant', links: ADMIN }] : [])];
  const allLinks = groups.flatMap((g) => g.links);

  function logOut() {
    clearSession();
    router.push('/login');
  }

  return (
    <div className="min-h-screen lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:text-ink">
        Skip to content
      </a>

      <aside className="on-navy fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-navy lg:flex">
        <div className="flex h-16 items-center px-6">
          <Link href="/" className="rounded-control">
            <Logo onNavy sub={false} />
          </Link>
        </div>
        <div className="flex flex-1 flex-col overflow-y-auto pb-6 pt-4">
          <SideNav pathname={pathname} groups={groups} />
          <p className="mt-6 px-6 text-xs leading-5 text-navy-ink-2/80">
            Slots are 30 minutes, 08:00–20:00 Pakistan time, up to 14 days ahead.
          </p>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
        <Menu
          label="Navigation"
          align="start"
          minWidth={232}
          items={allLinks.map((l) => ({ label: l.label, icon: l.icon, href: l.href }))}
          trigger={(props) => (
            <button
              type="button"
              {...props}
              aria-label="Open navigation"
              className="inline-flex size-10 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-sunken hover:text-ink lg:hidden"
            >
              <MenuIcon size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        />
        <Link href="/" className="rounded-control lg:hidden" aria-label="CampusBook overview">
          <LogoMark />
        </Link>
        <div className="hidden sm:block">
          <NowPkt />
        </div>
        <div className="ml-auto">{token ? <UserMenu user={user} onLogOut={logOut} /> : null}</div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1320px] px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
        {children}
      </main>
    </div>
  );
}
