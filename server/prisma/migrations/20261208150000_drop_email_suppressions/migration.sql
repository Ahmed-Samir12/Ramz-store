-- ADR-044: simpler emails. The Resend bounce webhook and the suppression list are removed; bounces are watched in the
-- Resend dashboard instead. Deploy the code first (the new code never reads this table), then this migration.
--
-- IRREVERSIBLE for the rows: any suppressed address recorded so far is deleted. Before running it on a database that
-- has real rows, export them if they matter:
--   \copy (SELECT * FROM email_suppressions) TO 'email_suppressions.csv' CSV HEADER
DROP TABLE IF EXISTS "email_suppressions";

-- Rollback (by hand): re-run the CREATE TABLE of 20261207140000_email_suppressions.
