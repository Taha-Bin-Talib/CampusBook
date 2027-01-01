// The product's own week view drawn in code with plausible data, for the landing
// and sign-in pages. Not interactive.
// A small week timetable drawn in code: the product's own view, with plausible data.
export default function TimetablePreview() {
  const days = ['Mon 4', 'Tue 5', 'Wed 6', 'Thu 7', 'Fri 8'];
  const times = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00'];
  const taken = new Set(['0-2', '0-3', '1-0', '1-1', '2-4', '2-5', '2-6', '3-1', '4-3', '4-4']);
  const mine = new Set(['3-4', '3-5']);
  return (
    <div className="rounded-panel border border-line bg-surface p-4 shadow-[0_24px_48px_-12px_rgb(8_14_36/0.45)] sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-ink">SST Lab 1</p>
          <p className="text-xs text-ink-3">SST building, 2nd floor</p>
        </div>
        <span className="rounded-[10px] bg-sunken p-1 text-xs font-medium text-ink">
          <span className="inline-block rounded-md border border-line bg-surface px-2.5 py-1">This week</span>
          <span className="inline-block px-2.5 py-1 text-ink-2">Next week</span>
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[40px_repeat(5,1fr)] gap-1">
        <span />
        {days.map((d, i) => (
          <span key={d} className="pb-1 text-center text-[11px] font-medium text-ink-3">
            {i === 3 ? <span className="rounded-full bg-accent px-1.5 py-0.5 text-white">{d}</span> : d}
          </span>
        ))}
        {times.map((t, r) => (
          <div key={t} className="contents">
            <span className="text-[11px] tabular-nums text-ink-3">{t.endsWith(':00') ? t : ''}</span>
            {days.map((d, c) => {
              const k = `${c}-${r}`;
              if (mine.has(k)) {
                return (
                  <span key={k} className="flex h-6 items-center justify-center rounded border-l-2 border-accent bg-accent-soft text-[10px] font-medium text-accent-ink">
                    Yours
                  </span>
                );
              }
              if (taken.has(k)) return <span key={k} className="hatch h-6 rounded border border-line bg-sunken" />;
              return (
                <span key={k} className="relative h-6 rounded border border-line bg-surface">
                  {c === 3 && r === 2 ? <span className="absolute inset-x-0 top-1/3 h-0.5 bg-accent" /> : null}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

