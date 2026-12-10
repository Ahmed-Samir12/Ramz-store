-- Grants (T8.6, ADR-049). Run as the owner or a superuser after roles.sql AND after every `prisma migrate deploy`
-- (deploy/deploy.sh does), so the migration table created by the first migration is revoked from the app too:
--   psql -v owner=ramz_owner -v app=ramz_app -v backup=ramz_backup -f grants.sql
-- Idempotent.
\set ON_ERROR_STOP on

-- Nobody but the owner may create objects in the schema (Postgres 15+ already revokes CREATE from PUBLIC; explicit).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app", :"backup";
SELECT format('GRANT CONNECT ON DATABASE %I TO %I, %I', current_database(), :'app', :'backup') \gexec

-- Tables that exist now ...
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app";
-- ... and every table a later migration creates as the owner.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"app";

-- The migration history is the owner's business only.
SELECT 'REVOKE ALL ON TABLE public._prisma_migrations FROM ' || quote_ident(:'app')
WHERE to_regclass('public._prisma_migrations') IS NOT NULL \gexec

