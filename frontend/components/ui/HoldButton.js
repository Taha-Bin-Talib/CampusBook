'use client';
// Hold to confirm: for things that cannot be undone, like cancelling a booking.
// Press and hold (mouse, touch, or Enter/Space) for about a second; a fill runs
// across the button and the action fires when it is full. Letting go early
// drains the fill and nothing happens. Timed in JavaScript, so it behaves the
// same with "reduce motion" turned on.
import { useEffect, useId, useRef, useState } from 'react';

export default function HoldButton({
  onConfirm,
  children,
  holdingLabel = 'Keep holding',
  busyLabel = 'Working',
  busy = false,
  disabled = false,
  duration = 900,
  tone = 'danger',
  className = '',
}) {
  const hintId = useId();
  const fillRef = useRef(null);
  const raf = useRef(0);
  const startAt = useRef(0);
  const [holding, setHolding] = useState(false);

  function paint(p, draining = false) {
    const el = fillRef.current;
    if (!el) return;
    el.style.transition = draining ? 'transform 200ms cubic-bezier(0.2,0,0,1)' : 'none';
    el.style.transform = `scaleX(${p})`;
  }

  function tick(now) {
    const p = Math.min(1, (now - startAt.current) / duration);
    paint(p);
    if (p >= 1) {
      setHolding(false);
      if (navigator.vibrate) navigator.vibrate(12);
      onConfirm();
      requestAnimationFrame(() => paint(0, true));
      return;
    }
    raf.current = requestAnimationFrame(tick);
  }

  function start() {
    if (disabled || busy || holding) return;
    setHolding(true);
    startAt.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  }

  function stop() {
    if (!holding) return;
    cancelAnimationFrame(raf.current);
    setHolding(false);
    paint(0, true);
  }

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const tones = {
    danger: { btn: 'border-line-strong text-bad hover:border-bad/40', fill: 'bg-bad/12' },
    primary: { btn: 'border-accent-line text-accent-ink hover:border-accent', fill: 'bg-accent/14' },
  }[tone];

  return (
    <>
      <button
        type="button"
        disabled={disabled || busy}
        aria-describedby={hintId}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          start();
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            start();
          }
        }}
        onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && stop()}
        onBlur={stop}
        onClick={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative isolate inline-flex min-h-10 touch-manipulation select-none items-center justify-center overflow-hidden rounded-control border bg-surface px-4 text-sm font-medium transition-[border-color,transform] duration-[var(--dur-fast)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60 ${tones.btn} ${className}`}
      >
        <span ref={fillRef} aria-hidden="true" className={`absolute inset-0 -z-10 origin-left ${tones.fill}`} style={{ transform: 'scaleX(0)' }} />
        <span aria-live="polite">{busy ? busyLabel : holding ? holdingLabel : children}</span>
      </button>
      <span id={hintId} className="sr-only">
        Press and hold for about a second to confirm.
      </span>
    </>
  );
}
