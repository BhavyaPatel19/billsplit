#!/usr/bin/env bash
# Proves a backup can be restored: loads a pg_dump archive into a throwaway Postgres container
# and runs sanity queries (migrations applied, core tables present, row counts).
#
#   infra/ops/restore-check.sh --file ./billsplit-20261207T033000Z.dump     # any machine
#   /opt/billsplit/ops/restore-check.sh --latest-s3 --max-age-hours 36      # on the host
#
# Options:
#   --file PATH           check this dump file
#   --latest-s3           download the newest dump under s3://$BACKUPS_BUCKET/postgres/
#   --max-age-hours N     fail when the dump is older than N hours (default: no limit)
#   --min-migrations N    fail when fewer migrations are recorded (default 1)
#   --image IMAGE         Postgres image for the scratch database (default postgres:17-alpine)
#
# Safe by construction: the scratch container has no network (--network none), no published
# ports and no named volumes, and is removed on exit. Nothing here can reach the production
# database; the dump is only read.
set -euo pipefail

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

dump=""
from_s3=false
max_age_hours=""
min_migrations=1
image="postgres:17-alpine"
# Tables the app cannot work without; a restore missing any of them is a failed restore.
required_tables=(users sessions accounts groups participants expenses expense_shares settlements receipts)

usage() {
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

fail() {
  echo "RESTORE CHECK FAILED: $*" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --file) dump="$2"; shift 2 ;;
    --latest-s3) from_s3=true; shift ;;
    --max-age-hours) max_age_hours="$2"; shift 2 ;;
    --min-migrations) min_migrations="$2"; shift 2 ;;
    --image) image="$2"; shift 2 ;;
    -h | --help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

work="$(mktemp -d)"
scratch="billsplit-restore-check-$$"
cleanup() {
  docker rm -f "${scratch}" >/dev/null 2>&1 || true
  rm -rf "${work}"
}
trap cleanup EXIT

# ---- 1. Find the dump ------------------------------------------------------------------------
if [[ "${from_s3}" == true ]]; then
  bucket="$(env_value BACKUPS_BUCKET)"
  region="$(env_value AWS_REGION)"
  [[ -n "${bucket}" && -n "${region}" ]] || fail "BACKUPS_BUCKET or AWS_REGION missing from ${APP_DIR}/.env"
  # Keys sort by their UTC timestamp, so the last one is the newest.
  key="$(aws s3api list-objects-v2 --region "${region}" --bucket "${bucket}" --prefix postgres/ \
    --query 'sort_by(Contents, &Key)[-1].Key' --output text)"
  [[ -n "${key}" && "${key}" != "None" ]] || fail "no dumps under s3://${bucket}/postgres/"
  modified="$(aws s3api head-object --region "${region}" --bucket "${bucket}" --key "${key}" \
    --query LastModified --output text)"
  dump="${work}/$(basename "${key}")"
  aws s3 cp --region "${region}" --only-show-errors "s3://${bucket}/${key}" "${dump}"
  source_label="s3://${bucket}/${key}"
  modified_epoch="$(date -d "${modified}" +%s)"
else
  [[ -n "${dump}" ]] || usage
  [[ -r "${dump}" ]] || fail "cannot read ${dump}"
  source_label="${dump}"
  # GNU stat first (Linux), then BSD stat (macOS).
  modified_epoch="$(stat -c %Y "${dump}" 2>/dev/null || stat -f %m "${dump}")"
fi

age_hours=$(( ($(date +%s) - modified_epoch) / 3600 ))
size="$(wc -c <"${dump}" | tr -d ' ')"
echo "dump:  ${source_label}"
echo "size:  ${size} bytes, ${age_hours}h old"

[[ "$(head -c 5 "${dump}")" == "PGDMP" ]] || fail "not a pg_dump custom-format archive"
if [[ -n "${max_age_hours}" && "${age_hours}" -gt "${max_age_hours}" ]]; then
  fail "newest dump is ${age_hours}h old (limit ${max_age_hours}h); are nightly backups running?"
fi

# ---- 2. Scratch database ---------------------------------------------------------------------
docker run -d --rm --name "${scratch}" --network none --memory 512m \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" -e POSTGRES_DB=restore_check \
  "${image}" >/dev/null

# The image's init runs a temporary server on the Unix socket only, then restarts; the final
# server is the one listening on TCP, so wait for that.
ready=false
for _ in $(seq 1 60); do
  if docker exec "${scratch}" pg_isready -q -h 127.0.0.1 -U postgres -d restore_check 2>/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
[[ "${ready}" == true ]] || fail "scratch Postgres did not start"

# ---- 3. Restore ------------------------------------------------------------------------------
# Foreign keys and unique indexes are rebuilt during the restore, so inconsistent data fails here.
started=$(date +%s)
docker exec -i "${scratch}" pg_restore -U postgres -d restore_check --no-owner --no-privileges \
  --exit-on-error <"${dump}" || fail "pg_restore reported errors"
echo "restore: $(( $(date +%s) - started ))s"

# ---- 4. Sanity queries -----------------------------------------------------------------------
psql_scratch() {
  docker exec -i "${scratch}" psql -U postgres -d restore_check -v ON_ERROR_STOP=1 -qAt "$@"
}

migrations="$(psql_scratch -c 'select count(*) from drizzle.__drizzle_migrations' 2>/dev/null)" ||
  fail "drizzle.__drizzle_migrations is missing"
echo "migrations recorded: ${migrations}"
[[ "${migrations}" -ge "${min_migrations}" ]] ||
  fail "only ${migrations} migrations recorded (expected at least ${min_migrations})"

for table in "${required_tables[@]}"; do
  [[ "$(psql_scratch -c "select to_regclass('public.${table}') is not null")" == "t" ]] ||
    fail "table public.${table} is missing"
done

echo "row counts:"
psql_scratch -F $'\t' <<'SQL' | while IFS=$'\t' read -r table rows; do printf '  %-22s %s\n' "${table}" "${rows}"; done
select format('select %L, count(*) from public.%I', tablename, tablename)
from pg_tables where schemaname = 'public' order by tablename
\gexec
SQL

echo "RESTORE CHECK PASSED"
