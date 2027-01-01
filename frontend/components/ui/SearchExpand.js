'use client';
// Search expand: a 40 px search button that opens into a field. The field is
// revealed with clip-path inside reserved space, so the toolbar never shifts.
// "/" focuses it from anywhere on the page, Escape clears and closes it.
// On phones it is always open.
import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export default function SearchExpand({ value, onChange, label = 'Search', placeholder = 'Search', width = 280 }) {
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  const open = focused || value.length > 0;

  useEffect(() => {
    function onKey(e) {
      const t = e.target;
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.key === '/' && !typing) {
        e.preventDefault();
        ref.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative h-10 w-full min-w-0 flex-1 sm:w-[var(--w)] sm:flex-none" style={{ '--w': `${width}px` }}>
      <input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onChange('');
            ref.current?.blur();
          }
        }}
        data-open={open}
        className={
          'absolute inset-0 h-10 w-full cursor-pointer rounded-control border border-line-strong bg-surface pl-3 pr-10 text-sm text-ink ' +
          'placeholder:text-ink-3 focus:cursor-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 ' +
          '[&::-webkit-search-cancel-button]:hidden transition-[clip-path,border-color] duration-[var(--dur-glide)] ease-out ' +
          'sm:[clip-path:inset(0_0_0_calc(100%-40px)_round_8px)] sm:data-[open=true]:[clip-path:inset(0_0_0_0_round_8px)] ' +
          'sm:data-[open=false]:placeholder:text-transparent'
        }
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            ref.current?.focus();
          }}
          className="absolute right-1 top-1 inline-flex size-8 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-sunken hover:text-ink"
        >
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : (
        <Search
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-3 text-ink-2"
        />
      )}
    </div>
  );
}
