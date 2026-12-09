// Job heartbeats (T8.3, ADR-054): one row per job in job_runs, written around every run. The alert rules read them
// (a job that stopped, or whose last run failed). Only a short error CODE is stored, never the message: messages can
// hold customer data or provider responses.
import { prisma } from '../database/prisma.js';

export function errorCode(err) {
  const raw = typeof err?.code === 'string' && err.code ? err.code : (err?.name ?? 'Error');
  return String(raw)
    .replace(/[^A-Za-z0-9_.-]/g, '_')
    .slice(0, 80);
}

export async function jobStarted(name, db = prisma) {
  await db.$executeRaw`
    INSERT INTO job_runs (name, last_started_at) VALUES (${name}, now())
    ON CONFLICT (name) DO UPDATE SET last_started_at = now()`;
}

export async function jobSucceeded(name, durationMs, db = prisma) {
  const ms = Math.max(0, Math.round(durationMs));
  await db.$executeRaw`
    INSERT INTO job_runs (name, last_success_at, last_duration_ms) VALUES (${name}, now(), ${ms})
    ON CONFLICT (name) DO UPDATE SET last_success_at = now(), last_duration_ms = ${ms}`;
}

export async function jobFailed(name, err, db = prisma) {
  const code = errorCode(err);
  await db.$executeRaw`
    INSERT INTO job_runs (name, last_error_at, last_error_code) VALUES (${name}, now(), ${code})
    ON CONFLICT (name) DO UPDATE SET last_error_at = now(), last_error_code = ${code}`;
}

export const heartbeat = { started: jobStarted, succeeded: jobSucceeded, failed: jobFailed };
