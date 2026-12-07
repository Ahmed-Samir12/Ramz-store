import { Fragment, useState } from 'react';
import { api } from '../../api/http.js';
import { Countdown } from '../../components/Countdown.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formMessage } from '../../lib/apiErrors.js';
import { presenceInfo } from '../../lib/availability.js';
import { isFull, NOTE_MAX_LENGTH, REASONS, targetsFor } from '../../lib/reassign.js';
import { emailReason } from '../../lib/notifications.js';
import { staffStatus } from '../../lib/staffTicket.js';

const POLL_MS = 30_000;

// The form under a ticket row: who gets it, and why. Never sends anything but the choices: the server checks the
// branch, the capacity rule, the deadline and that the ticket is still with the person this screen showed.
function ReassignForm({ ticket, targets, busy, onCancel, onSubmit }) {
  const [employeeId, setEmployeeId] = useState('');
  const [reasonCode, setReasonCode] = useState('EMPLOYEE_UNAVAILABLE');
  const [note, setNote] = useState('');
  const target = targets.find((employee) => String(employee.id) === employeeId);
  const noteRequired = reasonCode === 'OTHER';
  const ready = employeeId !== '' && (!noteRequired || note.trim() !== '');

  function submit(event) {
    event.preventDefault();
    if (!ready) return;
    onSubmit({
      employeeId: Number(employeeId),
      fromEmployeeId: ticket.employeeId,
      reasonCode,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  return (
    <form className="reassign-form" onSubmit={submit} aria-label={`نقل الطلب ${ticket.publicCode}`}>
      <label>
        الموظف الجديد
        <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
          <option value="">اختر موظفاً</option>
          {targets.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.fullName} · {presenceInfo(employee.status).label} · {employee.openTickets}/
              {employee.capacity}
            </option>
          ))}
        </select>
      </label>
      <label>
        السبب
        <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
          {REASONS.map((reason) => (
            <option key={reason.code} value={reason.code}>
              {reason.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        ملاحظة {noteRequired ? '(مطلوبة)' : '(اختيارية)'}
        <input
          type="text"
          value={note}
          maxLength={NOTE_MAX_LENGTH}
          required={noteRequired}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <p className="muted">
        لا تكتب بيانات العميل في الملاحظة. الموعد النهائي للطلب لا يتغير.
        {ticket.status === 'IN_PROGRESS' &&
          ' الطلب قيد التنفيذ: سيعود إلى «بانتظار البدء» عند الموظف الجديد.'}
      </p>
      {target && isFull(target) && (
        <p className="alert" role="alert">
          هذا الموظف وصل إلى حد السعة ({target.openTickets}/{target.capacity}). سيُنقل الطلب إليه
          رغم ذلك.
        </p>
      )}
      <div className="actions">
        <button type="submit" className="btn btn--small" disabled={busy || !ready}>
          تأكيد النقل
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          disabled={busy}
          onClick={onCancel}
        >
          إلغاء
        </button>
      </div>
    </form>
  );
}

// Open tickets and moving one to another employee of the same branch (T4.8). Read-only apart from that one action.
export function AdminTicketsPage() {
  usePageTitle('الطلبات المفتوحة');
  const tickets = usePolling('/admin/tickets', POLL_MS);
  const board = usePolling('/admin/availability', POLL_MS);
  const [editing, setEditing] = useState(null); // ticketId
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState('');

  async function reassign(ticket, body) {
    setBusy(true);
    setProblem(null);
    setDone('');
    try {
      const result = await api.post(`/admin/tickets/${ticket.ticketId}/reassign`, body);
      setDone(
        `نُقل الطلب ${ticket.publicCode} إلى الموظف الجديد.` +
          (result.targetOverCapacity ? ' تنبيه: الموظف تجاوز حد السعة.' : ''),
      );
      setEditing(null);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(false);
      tickets.reload(); // whatever the answer was, show what the server has now
      board.reload();
    }
  }

  const list = tickets.data?.tickets ?? [];

  return (
    <section aria-labelledby="tickets-title">
      <h2 id="tickets-title" className="section-title">
        الطلبات المفتوحة
      </h2>
      <p className="muted">
        الطلبات المسندة أو قيد التنفيذ. يمكنك نقل طلب إلى موظف آخر في الفرع نفسه؛ الموعد النهائي لا
        يتغير.
      </p>

      {!tickets.data && !tickets.error && (
        <p className="state" role="status">
          جارٍ التحميل…
        </p>
      )}
      {tickets.error && (
        <p className="alert" role="alert">
          {tickets.data ? 'تعذّر التحديث، البيانات المعروضة قديمة. ' : ''}
          {formMessage(tickets.error)}
        </p>
      )}
      {problem && (
        <p className="alert" role="alert">
          {formMessage(problem)}
        </p>
      )}
      {done && (
        <p className="state" role="status">
          {done}
        </p>
      )}

      {tickets.data && list.length === 0 && <p className="state">لا توجد طلبات مفتوحة.</p>}
      {list.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">الطلبات المفتوحة</caption>
            <thead>
              <tr>
                <th scope="col">الطلب</th>
                <th scope="col">الفرع</th>
                <th scope="col">الموظف</th>
                <th scope="col">الحالة</th>
                <th scope="col">الوقت المتبقي</th>
                <th scope="col">إجراء</th>
              </tr>
            </thead>
            <tbody>
              {list.map((ticket) => (
                <Fragment key={ticket.ticketId}>
                  <tr>
                    <td>
                      {ticket.publicCode}
                      {ticket.emailProblem && (
                        <strong className="late-tag"> {emailReason(ticket.emailProblem)}</strong>
                      )}
                      <br />
                      <span className="muted">{ticket.serviceName}</span>
                    </td>
                    <td>{ticket.branchName}</td>
                    <td>{ticket.employeeName}</td>
                    <td>{staffStatus(ticket.status).label}</td>
                    <td>
                      <Countdown dueAt={ticket.dueAt} serverNow={tickets.data.serverNow} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--small"
                        disabled={busy}
                        aria-label={`نقل الطلب ${ticket.publicCode} إلى موظف آخر`}
                        onClick={() =>
                          setEditing(editing === ticket.ticketId ? null : ticket.ticketId)
                        }
                      >
                        نقل
                      </button>
                    </td>
                  </tr>
                  {editing === ticket.ticketId && (
                    <tr>
                      <td colSpan={6}>
                        {board.data ? (
                          <ReassignForm
                            ticket={ticket}
                            targets={targetsFor(board.data, ticket)}
                            busy={busy}
                            onCancel={() => setEditing(null)}
                            onSubmit={(body) => reassign(ticket, body)}
                          />
                        ) : (
                          <p className="state" role="status">
                            جارٍ تحميل موظفي الفرع…
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
