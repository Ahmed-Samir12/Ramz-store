// Every call to the email provider lives in this one file (ADR-040, ADR-041). Tests replace it with vi.mock, so no
// test touches the network. Only the provider's message id comes back; the response body is never kept or logged.
//
//   sendEmail({ to, subject, html, text, idempotencyKey, tags }) -> { id }
//   throws ProviderError { status, name, retryAfterSeconds }   (status 0 = no HTTP answer: network, timeout)
//
// T5.4 defines the contract; the Resend implementation comes with T5.5.

export class ProviderError extends Error {
  constructor({ status = 0, name = null, retryAfterSeconds = null } = {}) {
    super(`email provider request failed (${status || 'no answer'})`);
    this.name = 'ProviderError';
    this.status = status;
    this.providerName = name; // Resend's error `name`, for example "rate_limit_exceeded"
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function sendEmail() {
  throw new ProviderError({ status: 0, name: 'provider_not_configured' });
}
