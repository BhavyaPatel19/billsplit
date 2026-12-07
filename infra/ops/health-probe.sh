#!/usr/bin/env bash
# Every minute (billsplit-health.timer): request the public readiness endpoint through the
# Elastic IP, so DNS, TLS, Caddy, the API and Postgres are all exercised, and push
# BillSplit/AppHealthy = 1 or 0. The app-unhealthy alarm fires on 0 or on missing data.
set -uo pipefail

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

host="$(env_value APP_HOST)"
if [[ -z "${host}" ]]; then
  echo "APP_HOST missing from ${APP_DIR}/.env" >&2
  exit 1
fi

if curl -fsS --max-time 10 -o /dev/null "https://${host}/api/readyz"; then
  put_metric AppHealthy 1
else
  echo "https://${host}/api/readyz failed" >&2
  put_metric AppHealthy 0
fi
