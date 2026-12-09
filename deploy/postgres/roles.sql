-- Database roles (T8.6, ADR-049): least privilege. Run with psql as a superuser, on the application database:
--   psql -v owner=ramz_owner -v app=ramz_app -v backup=ramz_backup \
--        -v app_password="$APP_PASSWORD" -v backup_password="$BACKUP_PASSWORD" -f roles.sql
--
--   owner   owns the schema and every table; runs `prisma migrate deploy` (DDL). Never used by the running app.
--   app     the running app: SELECT, INSERT, UPDATE, DELETE on tables, USAGE/SELECT on sequences. No DDL, no TRUNCATE,
--           no access to other databases. A stolen app password cannot drop or alter a table.
--   backup  read-only (pg_read_all_data) for pg_dump; cannot write anything.
-- Idempotent: safe to run again (passwords are reset to the given values). Then run grants.sql.
\set ON_ERROR_STOP on

SELECT format('CREATE ROLE %I LOGIN', :'app')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app') \gexec
SELECT format('CREATE ROLE %I LOGIN', :'backup')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'backup') \gexec

ALTER ROLE :"app" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 40 PASSWORD :'app_password';
ALTER ROLE :"backup" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 4 PASSWORD :'backup_password';

-- Read-only access for pg_dump (needs a superuser, so it lives here and not in grants.sql).
GRANT pg_read_all_data TO :"backup";
