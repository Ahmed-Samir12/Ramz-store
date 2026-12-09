// Where alerts go (T8.3, ADR-054; plan decision Q6: Telegram and email). Every channel is optional. Messages hold
// counts, rule names and times only: never customer data. Errors carry a status code, never the response body or the
// URL (the Telegram bot token is part of the URL).
import { config } from '../../config.js';
import { sendEmail } from '../notifications/email.provider.js';

const TIMEOUT_MS = 10_000;

export class ChannelError extends Error {
  constructor(channel, status) {
    super(`${channel} failed (${status})`);
    this.name = 'ChannelError';
    this.channel = channel;
    this.status = status;
  }
}

export async function sendTelegram(text, telegram) {
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${telegram.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: telegram.chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ChannelError('telegram', 0);
  }
  if (!res.ok) throw new ChannelError('telegram', res.status);
}

const escapeHtml = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

export async function sendAlertEmail({ subject, text, key }, to, emailSettings) {
  try {
    await sendEmail(
      {
        to,
        subject,
        text,
        html: `<pre style="font-family:monospace">${escapeHtml(text)}</pre>`,
        idempotencyKey: key,
        tags: [{ name: 'kind', value: 'alert' }],
      },
      emailSettings,
    );
  } catch (err) {
    throw new ChannelError('email', err?.status ?? 0);
  }
}

// Sends to every configured channel. Delivered when at least one channel took it; with no channel at all the alert
// is only logged, which also counts as delivered (nothing to retry).
export async function deliver(message, cfg = config, senders = { sendTelegram, sendAlertEmail }) {
  const attempts = [];
  if (cfg.alerts.telegram) attempts.push(senders.sendTelegram(message.text, cfg.alerts.telegram));
  if (cfg.alerts.emailTo && cfg.email.enabled) {
    attempts.push(senders.sendAlertEmail(message, cfg.alerts.emailTo, cfg.email));
  }
  if (attempts.length === 0) return { delivered: true, failures: [] };
  const settled = await Promise.allSettled(attempts);
  const failures = settled.filter((s) => s.status === 'rejected').map((s) => s.reason);
  return { delivered: failures.length < settled.length, failures };
}

// Dead-man's switch: tells the outside monitor "the alert check ran". If these calls stop (app down, alert job stuck,
// VPS gone) the outside monitor alerts on its own.
export async function pingHeartbeat(url) {
  let res;
  try {
    res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ChannelError('heartbeat', 0);
  }
  if (!res.ok) throw new ChannelError('heartbeat', res.status);
}
