// Shown when a request worked but there is nothing to list yet.
// Optional children are for an action, for example a link or a button.
export default function EmptyState({ icon: Icon, title, message, children }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      {Icon ? (
        <span className="mx-auto mb-4 inline-flex size-10 items-center justify-center rounded-full bg-sunken text-ink-2">
          <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
        </span>
      ) : null}
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {message ? <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-2">{message}</p> : null}
      {children ? <div className="mt-5 flex justify-center gap-2">{children}</div> : null}
    </div>
  );
}
