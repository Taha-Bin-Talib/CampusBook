'use client';
// Catches crashes while a page renders, so people never see a blank screen.
import ErrorState from '@/components/ErrorState';

export default function GlobalError({ reset }) {
  return (
    <ErrorState
      title="This page could not be shown"
      message="Something went wrong on our side. You can try again."
      onRetry={reset}
    />
  );
}
