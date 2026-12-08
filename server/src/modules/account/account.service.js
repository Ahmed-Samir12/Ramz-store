import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import {
  AppError,
  ConflictError,
  UnauthorizedError,
  ValidationError,
} from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { verifyPassword } from '../../shared/password.js';
import { EMAIL_CHANGE_HOURS, maskEmail } from '../notifications/email.templates.js';
import * as repo from './account.repository.js';

// T7.5 personal account (ADR-046, ADR-047). The account is ALWAYS the session's (staffId from req.staff.id): no
// function here takes an id from the request. Editable: fullName (freely) and email (current password, then a
// confirmation link sent to the new address). Role, branch, active state, capacity and the password are not editable
// here.

const isUniqueViolation = (err) => err?.code === 'P2002';
const emailTaken = () => new ConflictError('Email already used', 'EMAIL_TAKEN');
// One answer for every way a confirmation can fail (no pending change, another token, expired, cancelled): the
// caller cannot tell them apart, and does not need to.
const confirmationInvalid = () =>
  new AppError('Email confirmation link is invalid or expired', {
    status: 400,
    code: 'EMAIL_CONFIRMATION_INVALID',
    expose: true,
  });

// SHA-256 of the token, hex. The token is 256 random bits, so a fast hash is enough (no guessing to slow down); the
// database never holds the token itself, only this.
const hashToken = (token) => createHash('sha256').update(token, 'utf8').digest('hex');

function view(account) {
  return {
    id: account.id,
    fullName: account.fullName,
    email: account.email,
    role: account.role,
    active: account.active,
    branch: account.branch ? { id: account.branch.id, nameAr: account.branch.nameAr } : null,
    // Capacity matters only to employees; an admin has no ticket queue.
    maxOpenTickets: account.role === 'EMPLOYEE' ? account.maxOpenTickets : null,
    createdAt: account.createdAt.toISOString(),
    // ADR-047: an email change waiting for its link, or null. Never the token or its hash.
    pendingEmail: account.pendingEmail ?? null,
    pendingEmailExpiresAt: account.pendingEmail
      ? (account.emailChangeExpiresAt?.toISOString() ?? null)
      : null,
  };
}

function fieldError(path, code) {
  return new ValidationError([{ location: 'body', path, code, message: code }]);
}

export async function getAccount(staffId) {
  const account = await repo.findAccount(staffId);
  if (!account?.active) throw new UnauthorizedError(); // requireStaff already checked; a race is still a 401
  return view(account);
}

// The name changes at once. The email does NOT (ADR-047, superseding the immediate change of ADR-046): it is the
// login identifier and where security emails go, so the new address must prove it belongs to the person:
//  1. the current password (a hijacked, unattended session cannot move the login on its own);
//  2. a single-use link sent to the NEW address (a typo cannot lock the person out; nobody can claim an address they
//     do not read);
//  3. a notice to the OLD address (the owner learns of a change they did not ask for).
// Until the link is opened, the old address stays the login. A new request replaces the previous one (its link stops
// working). The session is kept: neither field is a credential (ADR-021).
export async function updateAccount(staffId, body) {
  const current = await repo.findForReauth(staffId);
  if (!current?.active) throw new UnauthorizedError();

  const data = {};
  const audits = [];
  let emailRequest = null;
  if (body.fullName !== undefined) {
    data.fullName = body.fullName;
    audits.push('account.update_name');
  }
  if (body.email !== undefined && body.email !== current.email) {
    if (body.currentPassword === undefined) throw fieldError('currentPassword', 'required');
    if (!(await verifyPassword(current.passwordHash, body.currentPassword))) {
      logger.warn(
        { event: 'account_email_change_failed', employeeId: staffId },
        'wrong current password',
      );
      throw fieldError('currentPassword', 'incorrect');
    }
    // Checked now so the person hears it at once; the unique index decides again at confirmation (race).
    // A logged-in staff member learns that the address is taken: unavoidable with unique logins. Rate limited and
    // audited (ADR-046).
    if (await repo.emailInUse(body.email)) throw emailTaken();

    const token = randomBytes(32).toString('base64url');
    data.pendingEmail = body.email;
    data.emailChangeTokenHash = hashToken(token);
    data.emailChangeExpiresAt = new Date(Date.now() + EMAIL_CHANGE_HOURS * 60 * 60 * 1000);
    emailRequest = { token, newEmail: body.email };
    audits.push('account.email_change_requested');
  }
  if (audits.length === 0) return getAccount(staffId); // same email, no name: nothing to save

  return runInTransaction(async (tx) => {
    const account = await repo.updateAccount(staffId, data, tx);
    if (emailRequest) {
      const fullName = account.fullName;
      await repo.queueEmail(
        'STAFF_EMAIL_CONFIRM',
        emailRequest.newEmail,
        { fullName, token: emailRequest.token },
        tx,
      );
      await repo.queueEmail(
        'STAFF_EMAIL_CHANGE_NOTICE',
        current.email,
        { fullName, maskedEmail: maskEmail(emailRequest.newEmail) },
        tx,
      );
    }
    // One audit row per action. Never the values (no names, no addresses).
    for (const action of audits)
      await recordAudit(tx, { actorId: staffId, action, targetId: staffId });
    return view(account);
  });
}

// POST /me/email/confirm. The token arrives from the page the email link opened, posted by the SAME logged-in account
// (the route is behind requireStaff): a link forwarded to, or stolen by, somebody else is useless without that
// account's session.
export async function confirmEmail(staffId, token) {
  const pending = await repo.findPendingChange(staffId);
  if (!pending?.active) throw new UnauthorizedError();
  if (!pending.pendingEmail || !pending.emailChangeTokenHash || !pending.emailChangeExpiresAt) {
    throw confirmationInvalid();
  }
  const given = Buffer.from(hashToken(token), 'hex');
  const stored = Buffer.from(pending.emailChangeTokenHash, 'hex');
  const matches = given.length === stored.length && timingSafeEqual(given, stored);
  if (!matches || pending.emailChangeExpiresAt.getTime() <= Date.now()) {
    logger.warn({ event: 'account_email_confirm_failed', employeeId: staffId }, 'bad or old link');
    throw confirmationInvalid();
  }

  try {
    return await runInTransaction(async (tx) => {
      // Conditional on the same hash, address and expiry: a cancel or a newer request in between wins.
      const changed = await repo.applyPendingChange(
        staffId,
        pending.emailChangeTokenHash,
        pending.pendingEmail,
        tx,
      );
      if (changed !== 1) throw confirmationInvalid();
      await recordAudit(tx, {
        actorId: staffId,
        action: 'account.update_email',
        targetId: staffId,
      });
      return view(await repo.findAccount(staffId, tx));
    });
  } catch (err) {
    // Another account took the address after the request. The pending change stays; the person can cancel it.
    if (isUniqueViolation(err)) throw emailTaken();
    throw err;
  }
}

// DELETE /me/email/pending. Idempotent: nothing pending is not an error.
export async function cancelEmailChange(staffId) {
  return runInTransaction(async (tx) => {
    if ((await repo.clearPendingChange(staffId, tx)) > 0) {
      await recordAudit(tx, {
        actorId: staffId,
        action: 'account.email_change_cancelled',
        targetId: staffId,
      });
    }
    const account = await repo.findAccount(staffId, tx);
    if (!account?.active) throw new UnauthorizedError();
    return view(account);
  });
}
