#!/bin/sh
# Runs once, on first start of an empty data volume.
#
# Roles (all application roles are prefixed `mochi_`):
#   mochi_admin  bootstrap superuser (created by the image) - never used by the app
#   mochi_owner  owns the databases/schema and runs migrations - NOT a superuser
#   mochi_app    the application at runtime - no SUPERUSER, no BYPASSRLS; RLS applies
#   mochi_auth   Better Auth only - may touch users + the auth tables, nothing else
#
# Superusers and table owners bypass RLS, so the app must only ever connect
# as mochi_app (see AGENTS.md, "DB connection conventions").
set -eu

psql -v ON_ERROR_STOP=1 \
  -v owner_pw="$MOCHI_OWNER_PASSWORD" \
  -v app_pw="$MOCHI_APP_PASSWORD" \
  -v auth_pw="$MOCHI_AUTH_PASSWORD" \
  --username "$POSTGRES_USER" --dbname postgres <<'EOSQL'
CREATE ROLE mochi_owner LOGIN PASSWORD :'owner_pw'
    NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
CREATE ROLE mochi_app LOGIN PASSWORD :'app_pw'
    NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
CREATE ROLE mochi_auth LOGIN PASSWORD :'auth_pw'
    NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;

CREATE DATABASE mochi OWNER mochi_owner;
CREATE DATABASE mochi_test OWNER mochi_owner;

REVOKE ALL ON DATABASE mochi FROM PUBLIC;
REVOKE ALL ON DATABASE mochi_test FROM PUBLIC;
GRANT CONNECT ON DATABASE mochi TO mochi_app, mochi_auth;
GRANT CONNECT ON DATABASE mochi_test TO mochi_app, mochi_auth;
EOSQL
