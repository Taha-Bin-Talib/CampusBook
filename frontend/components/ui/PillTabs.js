'use client';
// Tab pill glide: a white pill slides to the chosen tab. The pill is a layer
// clipped with clip-path (no width or left animation, so nothing reflows).
// Keyboard: arrow keys move between tabs, Home/End jump to the ends.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export default function PillTabs({ options, value, onChange, label, className = '', size = 'md' }) {
  const wrapRef = useRef(null);
  const tabRefs = useRef(new Map());
  const [clip, setClip] = useState(null);
  const [animate, setAnimate] = useState(false);

  const measure = useCallback(() => {
    const wrap = wrapRef.current;
    const tab = tabRefs.current.get(value);
    if (!wrap || !tab) return;
    const w = wrap.scrollWidth;
    const h = wrap.offsetHeight;
    const l = tab.offsetLeft;
    const t = tab.offsetTop;
    const r = w - (l + tab.offsetWidth);
    const b = h - (t + tab.offsetHeight);
    setClip({ fill: `inset(${t}px ${r}px ${b}px ${l}px round 6px)`, edge: `inset(${t - 1}px ${r - 1}px ${b - 1}px ${l - 1}px round 7px)` });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const id = requestAnimationFrame(() => setAnimate(true)); // glide only after the first paint
    const ro = new ResizeObserver(measure);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, [measure]);

  function onKeyDown(e) {
    const i = options.findIndex((o) => o.value === value);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = options[(i + 1) % options.length];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = options[(i - 1 + options.length) % options.length];
    if (e.key === 'Home') next = options[0];
    if (e.key === 'End') next = options[options.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.value);
    tabRefs.current.get(next.value)?.focus();
    tabRefs.current.get(next.value)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const pad = size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-3.5 text-sm';
  const layer = `pointer-events-none absolute inset-0 ${animate ? 'transition-[clip-path] duration-[var(--dur-glide)] ease-out' : ''}`;

  return (
    <div className={`max-w-full overflow-x-auto rounded-[10px] bg-sunken p-1 [scrollbar-width:none] ${className}`}>
      <div ref={wrapRef} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="relative flex w-max gap-1">
        {clip ? (
          <>
            <span aria-hidden="true" className={`${layer} bg-line-strong/60`} style={{ clipPath: clip.edge }} />
            <span aria-hidden="true" className={`${layer} bg-surface`} style={{ clipPath: clip.fill }} />
          </>
        ) : null}
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={String(o.value)}
              ref={(el) => (el ? tabRefs.current.set(o.value, el) : tabRefs.current.delete(o.value))}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(o.value)}
              className={`relative z-10 inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors duration-[var(--dur-base)] ${pad} ${
                selected ? 'text-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {o.label}
              {o.count !== undefined ? (
                <span className={`tabular-nums text-xs ${selected ? 'text-ink-2' : 'text-ink-3'}`}>{o.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
