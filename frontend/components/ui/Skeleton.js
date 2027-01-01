'use client';
// Skeleton handoff: grey shapes in the place of the real content while it
// loads, then the skeleton fades out while the content fades in on top of it,
// in the same grid cell, so nothing jumps.
import { useState } from 'react';

export function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`animate-skeleton rounded-md bg-sunken ${className}`} />;
}

export function Handoff({ ready, skeleton, children, label = 'Loading' }) {
  const [hadSkeleton] = useState(!ready); // content that was ready at once needs no handoff
  const [gone, setGone] = useState(false);
  if (!ready && gone) setGone(false); // loading again (for example a new filter)

  const showSkeleton = !ready || (hadSkeleton && !gone);
  return (
    <div className="grid">
      {showSkeleton ? (
        <div
          className={`[grid-area:1/1] ${ready ? 'pointer-events-none animate-[fade-out_var(--dur-base)_ease-out_forwards]' : ''}`}
          onAnimationEnd={(e) => {
            if (ready && e.animationName === 'fade-out') setGone(true);
          }}
        >
          {!ready ? (
            <span role="status" className="sr-only">
              {label}
            </span>
          ) : null}
          {skeleton}
        </div>
      ) : null}
      {ready ? <div className={`[grid-area:1/1] ${hadSkeleton ? 'page-enter' : ''}`}>{children}</div> : null}
    </div>
  );
}
