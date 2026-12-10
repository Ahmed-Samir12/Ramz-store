import { Icon } from '../Icon.jsx';

// The top of a dashboard page (T8.8): one card holding who and where (avatar initial, title, a personal greeting), the
// page's controls (period, refresh) and a strip of small facts (date, period, last update), each with its icon.
// `meta`: [{ icon, text }] (falsy entries are skipped). Presentation only.
export function DashboardHeader({ title, titleId, subtitle, name, meta = [], children }) {
  const facts = meta.filter(Boolean);
  return (
    <header className="dash-header">
      <div className="dash-header__top">
        <div className="dash-header__intro">
          {name && (
            <span className="dash-header__avatar" aria-hidden="true">
              {name.trim().charAt(0)}
            </span>
          )}
          <div>
            <h1 id={titleId} className="dash-header__title">
              {title}
            </h1>
            {subtitle && <p className="dash-header__subtitle">{subtitle}</p>}
          </div>
        </div>
        {children && <div className="dash-header__actions">{children}</div>}
      </div>
      {facts.length > 0 && (
        <ul className="dash-header__meta">
          {facts.map((fact) => (
            <li key={fact.text}>
              <Icon name={fact.icon} size={16} />
              {fact.text}
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}
