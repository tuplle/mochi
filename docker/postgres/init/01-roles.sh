#!/bin/sh
# Runs once, on first start of an empty data volume.
#
# Roles:
#   mochi_admin  bootstrap superuser (created by the image) - not used by the app
#   mochi_owner  owns the databases/schema and runs migrations - NOT a superuser
#   app_user     used by the application at runtime - no SUPERUSER, no BYPASSRLS
#
# Superusers and table owners bypass RLS, so the app must only ever connect
# as app_user (see AGENTS.md, "DB connection conventions").
set -eu

psql -v ON_ERROR_STOP=1 \
  -v owner_pw="$MOCHI_OWNER_PASSWORD" \
  -v app_pw="$MOCHI_APP_PASSWORD" \
  --username "$POSTGRES_USER" --dbname postgres <<'EOSQL'
CREATE ROLE mochi_owner LOGIN PASSWORD :'owner_pw'
    NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
CREATE ROLE app_user LOGIN PASSWORD :'app_pw'
    NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;

CREATE DATABASE mochi OWNER mochi_owner;
CREATE DATABASE mochi_test OWNER mochi_owner;

REVOKE ALL ON DATABASE mochi FROM PUBLIC;
REVOKE ALL ON DATABASE mochi_test FROM PUBLIC;
GRANT CONNECT ON DATABASE mochi TO app_user;
GRANT CONNECT ON DATABASE mochi_test TO app_user;
EOSQL
