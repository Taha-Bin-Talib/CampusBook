// Shown when something failed. Pass a message that is safe for a person to read
// (use errorMessage(err) from lib/api.js) and, if the action can be repeated, onRetry.
export default function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-6 text-center">
      <h2 className="text-lg font-semibold text-red-900">{title}</h2>
      {message ? <p className="mx-auto mt-2 max-w-md text-red-900">{message}</p> : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 min-h-11 rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
