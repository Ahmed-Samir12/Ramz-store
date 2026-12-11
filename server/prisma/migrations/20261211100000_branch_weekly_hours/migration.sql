-- ADR-061: branch hours become structured (one entry per weekday, Riyadh time) instead of free text.
-- EXPAND step only (ADR-050): the previous release, still serving during a blue/green switch or after a rollback,
-- reads and writes branches.working_hours and never sees the new column. Dropping working_hours is a later release.
--
-- branches.weekly_hours  JSONB, NULL = not entered yet: working_hours (free text) is still the source for that row.
--   {"sat":[{"open":"08:00","close":"12:00"}, ...], ..., "fri":[]}
-- branches.working_hours TEXT, unchanged. The new release keeps writing an Arabic text copy of weekly_hours into it,
--   so the previous release shows correct hours after a rollback.

-- 1. New column. No default: a row inserted by the previous release stays on its own text.
ALTER TABLE "branches" ADD COLUMN "weekly_hours" JSONB;
-- A test or script that sets neither column gets an empty text instead of a NOT NULL error.
ALTER TABLE "branches" ALTER COLUMN "working_hours" SET DEFAULT '';

-- 2. Backfill only text in the one format the seed and the docs used, with no weekday named:
--      "08:00–12:00, 16:00–23:30 (Asia/Riyadh)"   (one or two periods, en dash or hyphen, label optional)
--    Such text means "every day", so all seven days get the same periods. A row is converted only when every period
--    is a valid time and closes after it opens (and the second starts after the first ends): the same rules as the
--    server's zod schema. Any other text (weekday names, "9 ص", "يحدد لاحقًا") keeps weekly_hours NULL and is shown
--    as it is until an admin enters the hours with the new form. Nothing is guessed, and working_hours is not touched.
DO $$
DECLARE
  row_ record;
  parts text[];
  periods jsonb;
  valid boolean;
  t text;
BEGIN
  FOR row_ IN SELECT id, working_hours AS txt FROM branches LOOP
    parts := regexp_match(
      row_.txt,
      '^\s*(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})(?:\s*[,،]\s*(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2}))?\s*(?:\(Asia/Riyadh\))?\s*$'
    );
    CONTINUE WHEN parts IS NULL;

    valid := true;
    FOREACH t IN ARRAY array_remove(parts, NULL) LOOP
      IF t !~ '^(?:[01]\d|2[0-3]):[0-5]\d$' AND t <> '24:00' THEN valid := false; END IF;
    END LOOP;
    -- "HH:MM" compares correctly as text. Opening times cannot be 24:00; each period closes after it opens; the
    -- second period starts after the first ends.
    IF valid AND (parts[1] = '24:00' OR parts[2] <= parts[1]) THEN valid := false; END IF;
    IF valid AND parts[3] IS NOT NULL
       AND (parts[3] = '24:00' OR parts[4] <= parts[3] OR parts[3] <= parts[2]) THEN
      valid := false;
    END IF;
    CONTINUE WHEN NOT valid;

    periods := jsonb_build_array(jsonb_build_object('open', parts[1], 'close', parts[2]));
    IF parts[3] IS NOT NULL THEN
      periods := periods || jsonb_build_array(jsonb_build_object('open', parts[3], 'close', parts[4]));
    END IF;

    UPDATE branches
    SET weekly_hours = jsonb_build_object(
          'sat', periods, 'sun', periods, 'mon', periods, 'tue', periods,
          'wed', periods, 'thu', periods, 'fri', periods)
    WHERE id = row_.id;
  END LOOP;
END $$;

-- 3. Shape backstop. The full rules (times, order, overlap) are in server/src/shared/branch-hours.js.
ALTER TABLE "branches" ADD CONSTRAINT "branches_weekly_hours_shape" CHECK (
  weekly_hours IS NULL OR (
    jsonb_typeof(weekly_hours) = 'object'
    AND weekly_hours ?& ARRAY['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri']
    AND jsonb_typeof(weekly_hours -> 'sat') = 'array' AND jsonb_array_length(weekly_hours -> 'sat') <= 2
    AND jsonb_typeof(weekly_hours -> 'sun') = 'array' AND jsonb_array_length(weekly_hours -> 'sun') <= 2
    AND jsonb_typeof(weekly_hours -> 'mon') = 'array' AND jsonb_array_length(weekly_hours -> 'mon') <= 2
    AND jsonb_typeof(weekly_hours -> 'tue') = 'array' AND jsonb_array_length(weekly_hours -> 'tue') <= 2
    AND jsonb_typeof(weekly_hours -> 'wed') = 'array' AND jsonb_array_length(weekly_hours -> 'wed') <= 2
    AND jsonb_typeof(weekly_hours -> 'thu') = 'array' AND jsonb_array_length(weekly_hours -> 'thu') <= 2
    AND jsonb_typeof(weekly_hours -> 'fri') = 'array' AND jsonb_array_length(weekly_hours -> 'fri') <= 2
  )
);

-- 4. Rollback safety. The previous release edits only working_hours. When it changes that text, the structured
--    hours are stale: drop them, so the text an admin just typed is what customers see (also after the new release
--    comes back). The new release marks its own transaction with set_config('ramz.hours_writer', 'adr061', true)
--    (transaction-local) before it writes branch hours, and the trigger leaves those writes alone. A value comparison
--    is not enough: the new release may rewrite the same hours with a new text copy (the seed does).
CREATE FUNCTION branches_text_hours_wins() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.working_hours IS DISTINCT FROM OLD.working_hours
     AND NEW.weekly_hours IS NOT DISTINCT FROM OLD.weekly_hours
     AND coalesce(current_setting('ramz.hours_writer', true), '') <> 'adr061' THEN
    NEW.weekly_hours := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER branches_text_hours_wins
  BEFORE UPDATE OF working_hours ON branches
  FOR EACH ROW EXECUTE FUNCTION branches_text_hours_wins();
