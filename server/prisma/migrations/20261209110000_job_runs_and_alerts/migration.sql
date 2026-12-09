-- T8.3, ADR-054: job heartbeats and alert state. Additive only (expand/contract, ADR-050): the running version never
-- reads these tables, so it keeps working while this migration runs.

-- One row per background job, written by the job runner around every run. In Postgres, not Redis: it survives a
-- Redis restart and is in the backup.
CREATE TABLE "job_runs" (
  "name" TEXT NOT NULL,
  "last_started_at" TIMESTAMPTZ(3),
  "last_success_at" TIMESTAMPTZ(3),
  "last_error_at" TIMESTAMPTZ(3),
  "last_error_code" TEXT,
  "last_duration_ms" INTEGER,
  CONSTRAINT "job_runs_pkey" PRIMARY KEY ("name"),
  CONSTRAINT job_runs_error_code_short CHECK (last_error_code IS NULL OR length(last_error_code) <= 80),
  CONSTRAINT job_runs_duration_nonnegative CHECK (last_duration_ms IS NULL OR last_duration_ms >= 0)
);

-- One row per alert rule that has ever fired. Shared by every app instance, so only one of them sends each message
-- (conditional UPDATE ... RETURNING).
CREATE TABLE "alert_state" (
  "rule" TEXT NOT NULL,
  "firing_since" TIMESTAMPTZ(3),
  "last_notified_at" TIMESTAMPTZ(3),
  "last_value" TEXT,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "alert_state_pkey" PRIMARY KEY ("rule")
);

-- The alert rule "money received that cannot pay its ticket" reads these events every minute: a tiny partial index
-- instead of a scan of every event.
CREATE INDEX "ticket_events_money_problem_created_at_idx" ON "ticket_events" ("created_at")
WHERE type IN ('payment_mismatch', 'payment_after_cancel', 'payment_duplicate');
