#!/usr/bin/env bash
# Starts the sandbox's Postgres and creates the role the tests use. Safe to run again.
set -euo pipefail
pg_ctlcluster 16 main start 2>/dev/null || true
su postgres -c "psql -v ON_ERROR_STOP=1 -Atc \"DO \\\$\\\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='kabooom') THEN CREATE ROLE kabooom LOGIN PASSWORD 'kabooom' CREATEDB; END IF; END \\\$\\\$;\""
