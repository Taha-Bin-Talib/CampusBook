// Shown when a request worked but there is nothing to list yet.
// Optional children are for an action, for example a link or a button.
export default function EmptyState({ title, message, children }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {message ? <p className="mx-auto mt-2 max-w-md text-slate-600">{message}</p> : null}
      {children ? <div className="mt-4 flex justify-center">{children}</div> : null}
    </div>
  );
}
