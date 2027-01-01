// Shown when something failed. Pass a message that is safe for a person to read
// (use errorMessage(err) from lib/api.js) and, if the action can be repeated, onRetry.
import { CircleAlert } from 'lucide-react';
import { button } from '@/lib/ui';

export default function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <div role="alert" className="rounded-card border border-bad/25 bg-bad-soft px-6 py-10 text-center">
      <CircleAlert size={20} strokeWidth={1.5} aria-hidden="true" className="mx-auto mb-3 text-bad" />
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {message ? <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-2">{message}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} className={`${button.secondary} mt-5`}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
