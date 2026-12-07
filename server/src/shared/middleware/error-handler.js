import { AppError, ForbiddenError, NotFoundError } from '../errors.js';
import { logger } from '../logger.js';

// Messages shown to the customer (Arabic). The `code` stays in English for the code to read.
const messages = {
  400: 'تعذّر فهم الطلب. تحقق من البيانات وحاول مرة أخرى.',
  401: 'سجّل الدخول للمتابعة.',
  403: 'لا يمكن تنفيذ هذا الإجراء.',
  404: 'تعذّر العثور على المطلوب.',
  409: 'تعذّر إكمال الطلب بسبب تعارض في البيانات.',
  413: 'حجم البيانات المرسلة أكبر من المسموح.',
  429: 'تم إرسال طلبات كثيرة. حاول مرة أخرى بعد قليل.',
  500: 'حدث خطأ غير متوقع. نعتذر عن ذلك، حاول مرة أخرى لاحقاً.',
  503: 'الخدمة مشغولة أو غير متاحة الآن. حاول مرة أخرى بعد قليل.',
};

// Turns any error into an AppError so there is only one kind to handle.
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err?.code === 'EBADCSRFTOKEN')
    return new ForbiddenError('Invalid CSRF token', 'CSRF_INVALID');
  // Errors from the JSON parser (bad JSON, body too big) carry a safe 4xx status.
  if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500) {
    const code =
      err.type === 'entity.too.large'
        ? 'PAYLOAD_TOO_LARGE'
        : err.status === 400
          ? 'BAD_REQUEST'
          : 'CLIENT_ERROR';
    return new AppError('Client error', { status: err.status, code, expose: true, cause: err });
  }
  return new AppError('Internal error', { status: 500, code: 'INTERNAL_ERROR', cause: err });
}

// Used for every URL that no route handled.
export function notFoundHandler(req, res, next) {
  next(new NotFoundError());
}

// The only place where errors become responses. Details go to the logs, never to the browser.
// Response: { error: { code, message, requestId, details? } }
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const error = toAppError(err);
  const requestId = String(res.locals.requestId ?? '');

  // SERVER_BUSY is load shedding, not a fault: a warning, so a flood does not page anyone with error logs.
  if (error.status >= 500 && error.code !== 'SERVER_BUSY') {
    logger.error({ err: error.cause ?? error, code: error.code, requestId }, 'request failed');
  } else {
    logger.warn({ code: error.code, status: error.status, requestId }, 'request rejected');
  }

  if (Number.isInteger(error.retryAfterSeconds))
    res.set('Retry-After', String(error.retryAfterSeconds));
  res.status(error.status).json({
    error: {
      code: error.code,
      message: messages[error.status] ?? messages[error.status >= 500 ? 500 : 400],
      requestId,
      ...(error.expose && error.details ? { details: error.details } : {}),
    },
  });
}
