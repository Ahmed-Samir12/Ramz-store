// The hero picture: a laptop with a checklist, a calendar and a clock. Decorative, so it is hidden from screen
// readers. All colours come from CSS classes (styles/home.css), which use the design tokens.
export function HeroArt() {
  return (
    <svg className="art" viewBox="0 0 420 320" aria-hidden="true" focusable="false">
      <ellipse className="art__blob" cx="215" cy="170" rx="195" ry="140" />
      <rect className="art__screen-frame" x="70" y="50" width="240" height="160" rx="14" />
      <rect className="art__screen" x="80" y="60" width="220" height="140" rx="8" />
      {[0, 1, 2].map((row) => (
        <g key={row} transform={`translate(98 ${78 + row * 38})`}>
          <rect className="art__check" width="22" height="22" rx="6" />
          <path className="art__tick" d="M6 11.5l4 4 7-8" />
          <rect className="art__line" x="34" y="3" width="110" height="7" rx="3.5" />
          <rect className="art__line art__line--short" x="34" y="14" width="70" height="6" rx="3" />
        </g>
      ))}
      <path className="art__base" d="M48 214h284l-14 22H62z" />
      <rect className="art__calendar" x="290" y="70" width="86" height="82" rx="12" />
      <rect className="art__calendar-head" x="290" y="70" width="86" height="22" rx="12" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          className={i === 4 ? 'art__day art__day--on' : 'art__day'}
          x={302 + (i % 3) * 24}
          y={104 + Math.floor(i / 3) * 22}
          width="14"
          height="14"
          rx="4"
        />
      ))}
      <circle className="art__clock" cx="330" cy="206" r="40" />
      <circle className="art__clock-face" cx="330" cy="206" r="31" />
      <path className="art__hands" d="M330 206v-16M330 206l12 7" />
    </svg>
  );
}
