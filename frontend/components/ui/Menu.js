'use client';
// Origin-aware menu: it grows out of the button that opened it. The transform
// origin is the trigger's position relative to the menu, and the menu flips
// above the trigger when there is no room below.
// Keyboard: Enter/Space/ArrowDown opens, arrows move, Escape closes and
// returns focus to the trigger, Tab closes.
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const GAP = 6;

export default function Menu({ trigger, items, align = 'end', label, header = null, minWidth = 208 }) {
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const itemRefs = useRef([]);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false); // drives the enter/leave transition
  const [pos, setPos] = useState(null);

  const close = useCallback((refocus = true) => {
    setShown(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  // Place the menu next to the trigger and point its transform origin at it.
  useLayoutEffect(() => {
    if (!open || !menuRef.current || !triggerRef.current) return;
    const t = triggerRef.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = align === 'end' ? t.right - m.width : t.left;
    left = Math.max(8, Math.min(left, vw - m.width - 8));
    const below = t.bottom + GAP + m.height <= vh - 8 || t.top - GAP - m.height < 8;
    const top = below ? t.bottom + GAP : t.top - GAP - m.height;
    const originX = Math.max(8, Math.min(t.left + t.width / 2 - left, m.width - 8));
    setPos({ left, top, origin: `${originX}px ${below ? '0px' : `${m.height}px`}` });
    const id = requestAnimationFrame(() => {
      setShown(true);
      itemRefs.current.slice(0, items.length).find(Boolean)?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [open, align, items.length]);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) {
      if (!menuRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) close(false);
    }
    function onScroll() {
      close(false);
    }
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, close]);

  function onMenuKey(e) {
    const list = itemRefs.current.slice(0, items.length).filter(Boolean);
    const i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus();
    else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
    else if (e.key === 'Home') list[0]?.focus();
    else if (e.key === 'End') list[list.length - 1]?.focus();
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') close(false);
    else return;
    if (e.key !== 'Tab') e.preventDefault();
  }

  const triggerProps = {
    ref: triggerRef,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    onClick: () => (open ? close(false) : setOpen(true)),
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown' && !open) {
        e.preventDefault();
        setOpen(true);
      }
    },
  };

  const itemClass = (tone) =>
    `flex min-h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-sm outline-none transition-colors duration-[var(--dur-fast)] ${
      tone === 'danger' ? 'text-bad hover:bg-bad-soft focus:bg-bad-soft' : 'text-ink hover:bg-sunken focus:bg-sunken'
    }`;

  return (
    <>
      {trigger(triggerProps, open)}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              onKeyDown={onMenuKey}
              onTransitionEnd={(e) => {
                if (e.target === menuRef.current && !shown) setOpen(false);
              }}
              style={{
                minWidth,
                left: pos?.left ?? -9999,
                top: pos?.top ?? 0,
                transformOrigin: pos?.origin,
                opacity: shown ? 1 : 0,
                transform: shown ? 'scale(1)' : 'scale(0.94)',
              }}
              className="fixed z-50 rounded-card border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgb(19_32_74/0.12),0_1px_2px_rgb(19_32_74/0.08)] transition-[opacity,transform] duration-[var(--dur-base)] ease-out"
            >
              {header}
              {items.map((item, i) => {
                const Icon = item.icon;
                const content = (
                  <>
                    {Icon ? <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 opacity-80" /> : null}
                    <span className="flex-1">{item.label}</span>
                  </>
                );
                const ref = (el) => (itemRefs.current[i] = el);
                return item.href ? (
                  <Link key={item.label} ref={ref} href={item.href} role="menuitem" tabIndex={-1} className={itemClass(item.tone)} onClick={() => close(false)}>
                    {content}
                  </Link>
                ) : (
                  <button
                    key={item.label}
                    ref={ref}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={itemClass(item.tone)}
                    onClick={() => {
                      close(false);
                      item.onSelect?.();
                    }}
                  >
                    {content}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
