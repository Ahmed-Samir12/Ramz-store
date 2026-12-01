// Password hashing and checking with argon2id (task T1.4, ADR-020).
// The `argon2` package does the cryptography. We never write our own.
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

// The OWASP minimum for argon2id: 19 MiB of memory, 2 passes, 1 lane. The salt is random per hash.
// If you raise these numbers later, old hashes still verify (the numbers are stored inside each hash).
export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
});

// Rules for NEW passwords (create-admin script now, change-password and admin screens later).
// The login form only caps the length (200), so a long input cannot make the server hash megabytes.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;

// A random one-time password for a new or reset account: 16 URL-safe characters (96 bits).
export function generateTemporaryPassword() {
  return randomBytes(12).toString('base64url');
}

export function hashPassword(plain) {
  return argon2.hash(plain, ARGON2_OPTIONS);
}

// We only accept argon2id hashes. An argon2i/argon2d or plain-text value in the database is treated
// as "no usable hash": the login fails safely instead of verifying against something weaker.
export function isArgon2idHash(value) {
  return typeof value === 'string' && value.startsWith('$argon2id$');
}

// true only when the password matches. Never throws: a broken or unsupported hash is just "false".
export async function verifyPassword(hash, plain) {
  if (!isArgon2idHash(hash) || typeof plain !== 'string') return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// A real hash of a random password nobody knows. Login verifies against it when the account does not
// exist (or has no usable hash), so "unknown account" costs the same time as "wrong password".
let dummyHash;
export function getDummyHash() {
  // A failed hash must not stay cached: the next call tries again.
  dummyHash ??= hashPassword(randomBytes(32).toString('hex')).catch((err) => {
    dummyHash = undefined;
    throw err;
  });
  return dummyHash;
}

// Call once at startup (server.js) so the very first login does not pay for creating the dummy hash.
export async function primePasswordHashing() {
  await getDummyHash();
}
