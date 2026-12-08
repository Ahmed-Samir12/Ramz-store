// The top of a dashboard page: title, a short welcome or description, small facts (date, period, last update) and
// actions (period selector, refresh). Presentation only.
export function DashboardHeader({ title, titleId, subtitle, meta = [], children }) {
  return (
    <header className="dash-header">
      <div className="dash-header__text">
        <h1 id={titleId} className="dash-header__title">
          {title}
        </h1>
        {subtitle && <p className="dash-header__subtitle">{subtitle}</p>}
        {meta.length > 0 && (
          <ul className="dash-header__meta">
            {meta.filter(Boolean).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>
      {children && <div className="dash-header__actions">{children}</div>}
    </header>
  );
}
