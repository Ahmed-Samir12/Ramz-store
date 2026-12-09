#!/bin/bash
# First-start initialisation of the production/staging Postgres container (T8.6, ADR-049).
# The official image runs this once, when the data directory is empty, as the superuser POSTGRES_USER.
# It creates:
#   RAMZ_DB         the application database, owned by RAMZ_OWNER (not a superuser; runs migrations)
#   RAMZ_APP        DML only (the running app)
#   RAMZ_BACKUP     read only (pg_dump)
# Passwords come from the container environment (the 0600 env file on the VPS) and are never printed.
set -euo pipefail

: "${RAMZ_DB:=ramz}" "${RAMZ_OWNER:=ramz_owner}" "${RAMZ_APP:=ramz_app}" "${RAMZ_BACKUP:=ramz_backup}"
: "${RAMZ_OWNER_PASSWORD:?}" "${RAMZ_APP_PASSWORD:?}" "${RAMZ_BACKUP_PASSWORD:?}"

psql=(psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --no-password --quiet)

"${psql[@]}" --dbname postgres -v owner="$RAMZ_OWNER" -v pw="$RAMZ_OWNER_PASSWORD" -v db="$RAMZ_DB" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'owner') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner') \gexec
ALTER ROLE :"owner" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'pw';
SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'owner') WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db') \gexec
SQL

# The public schema belongs to pg_database_owner, which is RAMZ_OWNER for this database.
"${psql[@]}" --dbname "$RAMZ_DB" -v owner="$RAMZ_OWNER" -v app="$RAMZ_APP" -v backup="$RAMZ_BACKUP" \
  -v app_password="$RAMZ_APP_PASSWORD" -v backup_password="$RAMZ_BACKUP_PASSWORD" \
  -f /docker-entrypoint-initdb.d/sql/roles.sql
"${psql[@]}" --dbname "$RAMZ_DB" -v owner="$RAMZ_OWNER" -v app="$RAMZ_APP" -v backup="$RAMZ_BACKUP" \
  -f /docker-entrypoint-initdb.d/sql/grants.sql

echo "ramz roles and database ready"
