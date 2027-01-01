// CampusBook mark: a 2 x 2 timetable with one slot taken in UMT orange.
export function LogoMark({ size = 24, onNavy = false }) {
  const cell = onNavy ? 'rgb(255 255 255 / 0.9)' : '#13204a';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2" width="9" height="9" rx="2.5" fill="none" stroke={cell} strokeWidth="1.75" />
      <rect x="13" y="2" width="9" height="9" rx="2.5" fill="#f08a3c" />
      <rect x="2" y="13" width="9" height="9" rx="2.5" fill="none" stroke={cell} strokeWidth="1.75" />
      <rect x="13" y="13" width="9" height="9" rx="2.5" fill="none" stroke={cell} strokeWidth="1.75" />
    </svg>
  );
}

export default function Logo({ onNavy = false, sub = true }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark onNavy={onNavy} />
      <span className="leading-tight">
        <span className={`block text-[15px] font-semibold ${onNavy ? 'text-navy-ink' : 'text-navy'}`}>CampusBook</span>
        {sub ? (
          <span className={`block text-xs ${onNavy ? 'text-navy-ink-2' : 'text-ink-3'}`}>UMT · School of Systems and Technology</span>
        ) : null}
      </span>
    </span>
  );
}
