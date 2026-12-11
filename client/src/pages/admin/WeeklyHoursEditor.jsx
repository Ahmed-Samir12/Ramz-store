import { useId } from 'react';

// The admin's branch hours editor (ADR-061). One row per weekday, Saturday first: an open/closed switch, then one or
// two periods, each with an opening and a closing time chosen in Arabic 12-hour form (hour, minute, ص/م).
// The value is the server's shape, in Riyadh time:
//   { sat: [{ open: '08:00', close: '12:00' }, { open: '16:00', close: '23:30' }], ..., fri: [] }
// The checks below only give instant feedback; the server checks the same rules and is the one that decides.
// Past midnight: a period ends at "12:00 ص" at the latest (stored as "24:00"). Later hours go on the next day.

export const WEEKDAYS = [
  ['sat', 'السبت'],
  ['sun', 'الأحد'],
  ['mon', 'الاثنين'],
  ['tue', 'الثلاثاء'],
  ['wed', 'الأربعاء'],
  ['thu', 'الخميس'],
  ['fri', 'الجمعة'],
];

export const ALL_CLOSED = Object.freeze(Object.fromEntries(WEEKDAYS.map(([day]) => [day, []])));

const DEFAULT_PERIOD = { open: '09:00', close: '17:00' };
const SECOND_PERIOD = { open: '16:00', close: '22:00' };
const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

// '16:30' -> { hour: 4, minute: '30', half: 'pm' }. Midnight ('00:00' or the closing '24:00') is 12:00 ص.
export function splitTime(time) {
  const [h, minute] = time.split(':');
  const hours24 = Number(h) % 24;
  return { hour: hours24 % 12 === 0 ? 12 : hours24 % 12, minute, half: hours24 < 12 ? 'am' : 'pm' };
}

// The reverse. A CLOSING time of 12:00 ص means midnight at the end of the day: '24:00'.
export function joinTime({ hour, minute, half }, isClose) {
  const hours24 = (Number(hour) % 12) + (half === 'pm' ? 12 : 0);
  if (isClose && hours24 === 0 && minute === '00') return '24:00';
  return `${String(hours24).padStart(2, '0')}:${minute}`;
}

// The same rules as server/src/shared/branch-hours.js, as Arabic messages per period.
export function periodProblems(periods) {
  return periods.map((period, index) => {
    if (toMinutes(period.close) <= toMinutes(period.open)) {
      return 'وقت الإغلاق يجب أن يكون بعد وقت الفتح في اليوم نفسه. للساعات بعد منتصف الليل أضفها لليوم التالي.';
    }
    if (index > 0 && toMinutes(period.open) <= toMinutes(periods[index - 1].close)) {
      return 'الفترة الثانية يجب أن تبدأ بعد انتهاء الفترة الأولى.';
    }
    return null;
  });
}

// `short` is the visible word (يفتح / يغلق); `label` names the group for screen readers ("يفتح السبت").
function TimePicker({ short, label, value, isClose, onChange }) {
  const parts = splitTime(value);
  const minutes = MINUTES.includes(parts.minute) ? MINUTES : [...MINUTES, parts.minute].sort();
  const set = (change) => onChange(joinTime({ ...parts, ...change }, isClose));
  return (
    <span className="time-picker" role="group" aria-label={label}>
      <span className="time-picker__label" aria-hidden="true">
        {short}
      </span>
      <span className="time-picker__clock">
        <select
          aria-label={`${label}: الساعة`}
          value={parts.hour}
          onChange={(e) => set({ hour: Number(e.target.value) })}
        >
          {HOURS_12.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span aria-hidden="true">:</span>
        <select
          aria-label={`${label}: الدقيقة`}
          value={parts.minute}
          onChange={(e) => set({ minute: e.target.value })}
        >
          {minutes.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          className="time-picker__half"
          aria-label={`${label}: صباحاً أو مساءً`}
          value={parts.half}
          onChange={(e) => set({ half: e.target.value })}
        >
          <option value="am">ص</option>
          <option value="pm">م</option>
        </select>
      </span>
    </span>
  );
}

function DayRow({ name, periods, onChange, serverIssue }) {
  const id = useId();
  const open = periods.length > 0;
  const problems = periodProblems(periods);
  const message = problems.find(Boolean) ?? serverIssue;
  const errorId = `${id}-error`;

  const setPeriod = (index, change) =>
    onChange(periods.map((p, i) => (i === index ? { ...p, ...change } : p)));

  return (
    <div className="hours-day" aria-describedby={message ? errorId : undefined}>
      <span className="hours-day__name" id={`${id}-name`}>
        {name}
      </span>
      <label className="hours-switch">
        <input
          type="checkbox"
          role="switch"
          checked={open}
          aria-labelledby={`${id}-name ${id}-state`}
          onChange={(e) => onChange(e.target.checked ? [DEFAULT_PERIOD] : [])}
        />
        <span id={`${id}-state`}>{open ? 'مفتوح' : 'مغلق'}</span>
      </label>
      {open && (
        <div className="hours-day__periods">
          {periods.map((period, index) => {
            const which = index === 0 ? '' : ' (الفترة الثانية)';
            return (
              <div className="hours-period" key={index}>
                <TimePicker
                  short="يفتح"
                  label={`يفتح ${name}${which}`}
                  value={period.open}
                  isClose={false}
                  onChange={(open) => setPeriod(index, { open })}
                />
                <TimePicker
                  short="يغلق"
                  label={`يغلق ${name}${which}`}
                  value={period.close}
                  isClose
                  onChange={(close) => setPeriod(index, { close })}
                />
                {index === 1 && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => onChange(periods.slice(0, 1))}
                  >
                    حذف الفترة الثانية
                  </button>
                )}
              </div>
            );
          })}
          {periods.length === 1 && (
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => onChange([...periods, SECOND_PERIOD])}
            >
              إضافة فترة ثانية
            </button>
          )}
        </div>
      )}
      {message && (
        <p id={errorId} className="field__error hours-day__error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}

// value: the weekly hours, or null for a branch that still has legacy text (nothing is sent until the admin
// chooses to enter the hours). issues: the server's validation problems ({ path, text }) for this field.
export function WeeklyHoursEditor({ value, onChange, legacyText, issues = [] }) {
  const issueFor = (day) =>
    issues.find((issue) => issue.path.startsWith(`weeklyHours.${day}`))?.text ?? null;
  const general = issues.find((issue) => issue.path === 'weeklyHours')?.text;

  return (
    <fieldset className="hours-editor">
      <legend>ساعات العمل</legend>
      <p className="field__hint">
        الأوقات بتوقيت الرياض. أقصى وقت إغلاق 12:00 ص (منتصف الليل)؛ إن امتد الدوام بعد منتصف الليل
        فأضف الجزء المتبقي كفترة في اليوم التالي تبدأ 12:00 ص.
      </p>

      {value === null ? (
        <div className="hours-legacy">
          <p>
            ساعات هذا الفرع محفوظة نصاً قديماً: <bdi>«{legacyText}»</bdi>. يظهر للعملاء كما هو حتى
            تُدخل الساعات بالحقول.
          </p>
          <button type="button" className="btn btn--small" onClick={() => onChange(ALL_CLOSED)}>
            إدخال الساعات لكل يوم
          </button>
        </div>
      ) : (
        <>
          <div className="actions">
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() =>
                onChange(Object.fromEntries(WEEKDAYS.map(([day]) => [day, value.sat])))
              }
            >
              نسخ أوقات السبت لكل الأيام
            </button>
          </div>
          {WEEKDAYS.map(([day, name]) => (
            <DayRow
              key={day}
              name={name}
              periods={value[day] ?? []}
              serverIssue={issueFor(day)}
              onChange={(periods) => onChange({ ...value, [day]: periods })}
            />
          ))}
        </>
      )}
      {general && (
        <p className="field__error" role="alert">
          {general}
        </p>
      )}
    </fieldset>
  );
}
