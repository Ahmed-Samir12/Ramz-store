import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api/http.js';
import { Field } from '../../components/Field.jsx';
import { QueryBoundary } from '../../components/QueryBoundary.jsx';
import { DashboardHeader } from '../../components/dashboard/DashboardHeader.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { formMessage } from '../../lib/apiErrors.js';
import { formatDateTime, formatPrice } from '../../lib/format.js';
import { isOpenRequest, REQUEST_STATUS } from '../../lib/serviceRequests.js';
import { safeWhatsAppUrl } from '../../lib/staffTicket.js';

function Row({ label, children }) {
  return (
    <div className="request-detail__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Rejecting asks for confirmation and takes an optional internal reason (never sent to the customer by the system).
function RejectBox({ onReject, busy }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) {
    return (
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => setOpen(true)}
        disabled={busy}
      >
        رفض الطلب
      </button>
    );
  }
  return (
    <div className="confirm" role="group" aria-labelledby="reject-title">
      <p id="reject-title">رفض هذا الطلب؟ لا يمكن إنشاء خدمة منه بعد الرفض.</p>
      <Field
        label="سبب الرفض (اختياري، للاستخدام الداخلي)"
        name="reason"
        as="textarea"
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(_name, value) => setReason(value)}
      />
      <div className="actions">
        <button
          type="button"
          className="btn btn--small"
          disabled={busy}
          onClick={() => onReject(reason.trim())}
        >
          تأكيد الرفض
        </button>
        <button
          type="button"
          className="btn btn--small btn--ghost"
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          رجوع
        </button>
      </div>
    </div>
  );
}

// After the service is published: open WhatsApp with the prepared message, send it from the office phone, THEN confirm
// here. Opening the link records nothing (the system cannot see whether the message was sent, ADR-012).
function NotifyBox({ request, onNotified, busy }) {
  const [confirming, setConfirming] = useState(false);
  const whatsapp = safeWhatsAppUrl(request.whatsappUrl);

  if (request.notifiedAt) {
    return (
      <p className="notice" role="status">
        أُبلغ العميل {request.notifiedBy ? `بواسطة ${request.notifiedBy} ` : ''}في{' '}
        {formatDateTime(request.notifiedAt)}.
      </p>
    );
  }
  if (request.anonymized) {
    return <p className="muted">حُذفت بيانات التواصل لهذا الطلب.</p>;
  }
  if (!request.createdService?.publiclyVisible) {
    return (
      <p className="alert" role="alert">
        الخدمة غير ظاهرة في الموقع حالياً (موقوفة هي أو مجموعتها). فعّلها قبل إبلاغ العميل.
      </p>
    );
  }
  return (
    <div className="notify">
      {whatsapp ? (
        <a className="btn" href={whatsapp} target="_blank" rel="noopener noreferrer">
          إبلاغ العميل عبر واتساب
        </a>
      ) : (
        <p className="alert" role="alert">
          رقم الجوال غير صالح لإنشاء رابط واتساب.
        </p>
      )}
      {confirming ? (
        <div className="confirm" role="group" aria-labelledby="notify-confirm">
          <p id="notify-confirm">هل أُرسلت الرسالة للعميل فعلاً؟</p>
          <div className="actions">
            <button type="button" className="btn btn--small" disabled={busy} onClick={onNotified}>
              نعم، تم الإرسال
            </button>
            <button
              type="button"
              className="btn btn--small btn--ghost"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              رجوع
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          تم إرسال الرسالة
        </button>
      )}
    </div>
  );
}

function RequestDetail({ request, reload }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  async function act(path, body) {
    setBusy(true);
    setProblem(null);
    try {
      await api.post(`/admin/service-requests/${request.id}/${path}`, body);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(false);
      reload(); // the request changed whatever the answer was (another admin may have acted first)
    }
  }

  const open = isOpenRequest(request.status);
  const service = request.createdService;

  return (
    <>
      <DashboardHeader
        title={`طلب خدمة ${request.reference}`}
        subtitle={REQUEST_STATUS[request.status] ?? request.status}
      >
        <Link className="btn btn--ghost btn--small" to="/admin/service-requests">
          كل الطلبات
        </Link>
      </DashboardHeader>

      {problem && (
        <p className="alert" role="alert">
          {formMessage(problem)}
        </p>
      )}

      <section className="dash-panel" aria-labelledby="request-data">
        <h2 id="request-data" className="section-title">
          بيانات الطلب
        </h2>
        <dl className="request-detail">
          <Row label="رقم الطلب">
            <bdi dir="ltr">{request.reference}</bdi>
          </Row>
          <Row label="الحالة">{REQUEST_STATUS[request.status] ?? request.status}</Row>
          <Row label="اسم العميل">{request.anonymized ? '—' : request.customerName}</Row>
          <Row label="جوال العميل">
            {request.anonymized ? '—' : <bdi dir="ltr">+{request.customerPhone}</bdi>}
          </Row>
          <Row label="الخدمة المطلوبة">{request.requestedName}</Row>
          <Row label="الوصف">
            <span className="request-detail__text">
              {request.anonymized ? '—' : request.description}
            </span>
          </Row>
          <Row label="المجموعة">
            {request.categoryName} / {request.groupName}
            {!request.groupActive && ' (موقوفة)'}
          </Row>
          <Row label="تاريخ الإرسال">{formatDateTime(request.createdAt)}</Row>
          {request.reviewedAt && (
            <Row label="بدأت المراجعة">
              {formatDateTime(request.reviewedAt)} · {request.reviewedBy}
            </Row>
          )}
          {request.decidedAt && (
            <Row label={request.status === 'REJECTED' ? 'رُفض' : 'أُنشئت الخدمة'}>
              {formatDateTime(request.decidedAt)} · {request.decidedBy}
            </Row>
          )}
          {request.rejectReason && <Row label="سبب الرفض">{request.rejectReason}</Row>}
        </dl>
      </section>

      {open && (
        <section className="dash-panel" aria-labelledby="request-actions">
          <h2 id="request-actions" className="section-title">
            الإجراءات
          </h2>
          <div className="actions">
            {request.status === 'PENDING' && (
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => act('review')}
              >
                بدء المراجعة
              </button>
            )}
            <Link className="btn" to={`/admin/service-requests/${request.id}/create-service`}>
              إنشاء الخدمة
            </Link>
          </div>
          <RejectBox busy={busy} onReject={(reason) => act('reject', { reason })} />
        </section>
      )}

      {service && (
        <section className="dash-panel" aria-labelledby="request-service">
          <h2 id="request-service" className="section-title">
            الخدمة المنشورة
          </h2>
          <dl className="request-detail">
            <Row label="الاسم">{service.nameAr}</Row>
            <Row label="السعر">{formatPrice(service)}</Row>
            <Row label="الرابط">
              {service.url ? (
                <a href={service.url} target="_blank" rel="noopener noreferrer" dir="ltr">
                  {service.url}
                </a>
              ) : (
                '—'
              )}
            </Row>
          </dl>
          <p>
            <Link to={`/admin/services/${service.id}`}>تعديل الخدمة</Link>
          </p>
          <NotifyBox request={request} busy={busy} onNotified={() => act('notified')} />
        </section>
      )}
    </>
  );
}

// /admin/service-requests/:id. Loading this page shows the customer's name and phone, so the server audits every load.
export function ServiceRequestDetailPage() {
  const { id } = useParams();
  usePageTitle('طلب خدمة جديدة');
  const query = useApi(`/admin/service-requests/${encodeURIComponent(id)}`);
  return (
    <QueryBoundary query={query}>
      {({ request }) => <RequestDetail request={request} reload={query.reload} />}
    </QueryBoundary>
  );
}
