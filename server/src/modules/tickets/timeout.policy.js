// The numbers of the deadline sweeper (T4.9, ADR-007, ADR-033), in one place.

// A timeout can fire up to this late (ADR-007 accepts "up to a minute").
export const SWEEP_EVERY_MS = 60 * 1000;

// Tickets looked at per round, and rounds per run. After an outage the backlog is finished by the next runs.
export const SWEEP_BATCH_SIZE = 50;
export const SWEEP_MAX_BATCHES_PER_RUN = 20;
