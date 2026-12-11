// A branch's hours as the server sends them (ADR-061): display lines already in Arabic 12-hour time, Riyadh time,
// with no timezone label. [{ days: 'السبت – الخميس', times: '9:00 ص – 5:00 م' }, { days: 'الجمعة', times: 'مغلق' }]
// A legacy branch (text the migration could not convert) has one line with no `days`.
// Spans only, so it can sit inside a <label> (the branch picker's radio cards).
export function BranchHours({ lines }) {
  if (!lines || lines.length === 0) return null;
  return (
    <span className="branch-hours">
      <span className="sr-only">ساعات العمل: </span>
      {lines.map((line) => (
        <span className="branch-hours__line" key={`${line.days}|${line.times}`}>
          {line.days && <span className="branch-hours__days">{line.days}: </span>}
          <bdi className="branch-hours__times">{line.times}</bdi>
        </span>
      ))}
    </span>
  );
}
