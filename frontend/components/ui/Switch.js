'use client';
// Toggle squash: the thumb stretches toward where it is going while pressed,
// then slides and settles. The whole row is the switch, so it is easy to hit.
import { useState } from 'react';

export default function Switch({ checked, onChange, label, description, id }) {
  const [pressed, setPressed] = useState(false);
  const x = checked ? 16 : 0;
  const squash = pressed ? 'scaleX(1.28) scaleY(0.86)' : 'scaleX(1) scaleY(1)';

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setPressed(true)}
      onKeyUp={() => setPressed(false)}
      onBlur={() => setPressed(false)}
      className="flex w-full select-none items-start gap-3 rounded-card border border-line bg-surface p-3 text-left transition-colors duration-[var(--dur-fast)] hover:bg-canvas"
    >
      <span
        aria-hidden="true"
        className={`relative mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full px-0.5 transition-colors duration-[var(--dur-base)] ${
          checked ? 'bg-accent' : 'bg-line-strong'
        }`}
      >
        <span
          className="size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(19_32_74/0.25)] transition-transform duration-[var(--dur-base)] ease-out"
          style={{ transform: `translateX(${x}px) ${squash}`, transformOrigin: checked ? 'right center' : 'left center' }}
        />
      </span>
      <span>
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description ? <span className="mt-0.5 block text-sm text-ink-2">{description}</span> : null}
      </span>
    </button>
  );
}
