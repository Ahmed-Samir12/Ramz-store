import { Suspense, useId } from 'react';
import { DashboardEmptyState, DashboardSkeleton } from './DashboardStates.jsx';

// A chart with what every chart needs (ADR-045): a title, a one-line text summary (the chart's meaning for screen
// readers and for anyone who does not read charts), the data as a real table behind "عرض البيانات كجدول", and an
// empty state instead of a misleading flat line. The chart itself is aria-hidden: the summary and table carry it.
export function ChartCard({
  title,
  summary,
  empty,
  emptyText = 'لا توجد بيانات في هذه الفترة.',
  table,
  actions,
  className = '',
  children,
}) {
  const titleId = useId();
  return (
    <section className={`chart-card ${className}`} aria-labelledby={titleId}>
      <div className="chart-card__head">
        <h2 id={titleId} className="chart-card__title">
          {title}
        </h2>
        {actions}
      </div>
      {summary && <p className="chart-card__summary">{summary}</p>}
      {empty ? (
        <DashboardEmptyState text={emptyText} />
      ) : (
        <div className="chart-card__plot" aria-hidden="true">
          <Suspense fallback={<DashboardSkeleton label="جارٍ تحميل الرسم البياني…" />}>
            {children}
          </Suspense>
        </div>
      )}
      {table && !empty && (
        <details className="chart-card__table">
          <summary>عرض البيانات كجدول</summary>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr>
                  {table.columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, index) => (
                      <td key={index}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
