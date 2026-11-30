#!/usr/bin/env bash
# Roda uma única vez, quando o volume do Postgres é criado.
#   airflow      metadados do Airflow
#   safehorizon  dono do warehouse; usado pelo pipeline
#   dashboard    somente leitura (papel safehorizon_reader), usado pelo Next.js
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
     -v airflow_pw="$AIRFLOW_DB_PASSWORD" \
     -v warehouse_pw="$SAFEHORIZON_DB_PASSWORD" \
     -v dashboard_pw="$DASHBOARD_DB_PASSWORD" <<'SQL'
CREATE ROLE airflow LOGIN PASSWORD :'airflow_pw';
CREATE DATABASE airflow OWNER airflow;

CREATE ROLE safehorizon LOGIN PASSWORD :'warehouse_pw';
CREATE DATABASE safehorizon OWNER safehorizon;

CREATE ROLE safehorizon_reader NOLOGIN;
CREATE ROLE dashboard LOGIN PASSWORD :'dashboard_pw' IN ROLE safehorizon_reader;
ALTER ROLE dashboard SET statement_timeout = '15s';
ALTER ROLE dashboard SET default_transaction_read_only = on;
SQL
