// Owner: M3 (task 3.2). One labelled input with an optional hint and error.
// The label is always visible (never only a placeholder), and the error is tied
// to the input with aria-describedby so screen readers read it out.
import { input, label as labelClass } from '@/lib/ui';

export default function FormField({ id, label, hint, error, ...inputProps }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {hint ? (
        <p id={hintId} className="mt-0.5 text-xs text-ink-3">
          {hint}
        </p>
      ) : null}
      <input
        id={id}
        name={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${input} mt-1.5 ${error ? 'border-bad focus:border-bad focus:ring-bad/20' : ''}`}
        {...inputProps}
      />
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
