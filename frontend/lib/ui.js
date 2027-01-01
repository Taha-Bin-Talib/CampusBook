// Shared class names, so every button, input and card looks the same.
// Colour roles follow the 60-30-10 rule in app/globals.css.

const base =
  'inline-flex min-h-10 select-none items-center justify-center gap-2 rounded-control px-4 text-sm font-medium ' +
  'transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] ' +
  'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55';

export const button = {
  // The 10%: one per screen, for the main action.
  primary: `${base} bg-accent text-white hover:bg-accent-hover`,
  secondary: `${base} border border-line-strong bg-surface text-ink hover:bg-sunken`,
  quiet: `${base} text-ink-2 hover:bg-sunken hover:text-ink`,
  danger: `${base} border border-line-strong bg-surface text-bad hover:bg-bad-soft`,
};

export const input =
  'block min-h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-sm text-ink ' +
  'placeholder:text-ink-3 transition-[border-color,box-shadow] duration-[var(--dur-fast)] ' +
  'hover:border-ink-3 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20';

export const card = 'rounded-card border border-line bg-surface';

export const label = 'block text-sm font-medium text-ink';
