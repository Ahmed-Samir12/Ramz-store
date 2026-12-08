import { beforeEach, describe, expect, it, vi } from 'vitest';

// The SMTP transport for development (ADR-044) against a mocked Nodemailer: the options we give it, the message we
// send, and how failures map onto the outbox decisions. No network.
const sendMail = vi.fn();
const createTransport = vi.fn(() => ({ sendMail }));
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const { ProviderError, sendEmail, smtpFailure } =
  await import('../src/modules/notifications/email.provider.js');
const { classify } = await import('../src/modules/notifications/email.policy.js');

const smtp = { host: 'sandbox.smtp.mailtrap.io', port: 2525, user: 'u1', pass: 'p1' };
const settings = {
  transport: 'smtp',
  enabled: true,
  smtp,
  from: 'Ramz Test <no-reply@ramz.example>',
  replyTo: 'support@ramz.example',
};
const message = {
  to: 'c@example.com',
  subject: 'تأكيد',
  html: '<p>x</p>',
  text: 'x',
  idempotencyKey: 'ramz-email-7',
  tags: [{ name: 'kind', value: 'booking_confirmed' }],
};

async function failure(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a failure');
}

describe('SMTP transport (ADR-044)', () => {
  beforeEach(() => {
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: '<abc@mailtrap>' });
  });

  it('sends the message with our sender and reply address, and keeps no id', async () => {
    expect(await sendEmail(message, settings)).toEqual({ id: null });
    expect(sendMail).toHaveBeenCalledWith({
      from: settings.from,
      to: 'c@example.com',
      subject: 'تأكيد',
      html: '<p>x</p>',
      text: 'x',
      replyTo: 'support@ramz.example',
    });
  });

  it('requires TLS for a remote host, with timeouts, and reuses one transporter', async () => {
    createTransport.mockClear();
    const other = { ...settings, smtp: { ...smtp, user: 'u2' } };
    await sendEmail(message, other);
    await sendEmail(message, other);
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport.mock.calls[0][0]).toMatchObject({
      host: 'sandbox.smtp.mailtrap.io',
      port: 2525,
      secure: false,
      requireTLS: true,
      auth: { user: 'u2', pass: 'p1' },
      connectionTimeout: 10_000,
      socketTimeout: 10_000,
    });
  });

  it('allows a local sandbox without TLS or a login, and uses implicit TLS on 465', async () => {
    createTransport.mockClear();
    await sendEmail(message, {
      ...settings,
      smtp: { host: 'localhost', port: 1025, user: null, pass: null },
    });
    const local = createTransport.mock.calls[0][0];
    expect(local).toMatchObject({ requireTLS: false, secure: false });
    expect(local).not.toHaveProperty('auth');

    await sendEmail(message, { ...settings, smtp: { ...smtp, port: 465 } });
    expect(createTransport.mock.calls[1][0]).toMatchObject({ secure: true });
  });

  it('leaves the reply address out when none is set', async () => {
    await sendEmail(message, { ...settings, replyTo: null });
    expect(sendMail.mock.calls[0][0]).not.toHaveProperty('replyTo');
  });

  it.each([
    [{ code: 'EAUTH', responseCode: 535 }, 401, 'smtp_auth', 'config'],
    [{ responseCode: 550 }, 422, 'smtp_rejected', 'permanent'],
    [{ responseCode: 451 }, 503, 'smtp_try_later', 'transient'],
    [{ code: 'ETIMEDOUT' }, 0, null, 'transient'],
    [{ code: 'ECONNREFUSED' }, 0, null, 'transient'],
    [undefined, 0, null, 'transient'],
  ])('maps %j to %i %s (%s)', (err, status, name, decision) => {
    expect(smtpFailure(err)).toEqual({ status, name });
    expect(classify({ status, name })).toBe(decision);
  });

  it('throws a ProviderError that carries no SMTP text (it can repeat the address)', async () => {
    const smtpError = Object.assign(new Error('550 5.1.1 <c@example.com>: mailbox unavailable'), {
      responseCode: 550,
      response: '550 5.1.1 <c@example.com>: mailbox unavailable',
    });
    sendMail.mockRejectedValue(smtpError);
    const err = await failure(sendEmail(message, settings));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ status: 422, providerName: 'smtp_rejected' });
    expect(JSON.stringify({ ...err, message: err.message })).not.toContain('c@example.com');
  });

  it('refuses to send when not configured', async () => {
    sendMail.mockClear();
    const err = await failure(sendEmail(message, { ...settings, enabled: false }));
    expect(err).toMatchObject({ status: 0, providerName: 'provider_not_configured' });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
