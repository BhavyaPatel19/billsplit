#!/usr/bin/env bash
# Nightly Postgres backup (billsplit-backup.timer): pg_dump in custom format from the running
# postgres container, checked with `pg_restore --list`, uploaded to the backups bucket under
# postgres/, then BillSplit/BackupSucceeded = 1 is pushed. The backup-missing alarm fires when
# no backup succeeded for 26 hours. Old dumps expire through the bucket's lifecycle rule.
#
# On the host:   /opt/billsplit/ops/backup.sh
# Locally:       infra/ops/backup.sh --container billsplit-postgres-1 --database billsplit_obs \
#                  --out-dir /tmp/backups        (writes the dump there; no upload, no metric)
#
# Read-only for the database: pg_dump takes a consistent snapshot and changes nothing.
set -euo pipefail

# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

container=""
database="billsplit"
db_user="billsplit"
out_dir=""

usage() {
  sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --container) container="$2"; shift 2 ;;
    --database) database="$2"; shift 2 ;;
    --user) db_user="$2"; shift 2 ;;
    --out-dir) out_dir="$2"; shift 2 ;;
    -h | --help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

if [[ -z "${container}" ]]; then
  container="$(docker compose -f "${APP_DIR}/compose.prod.yml" --env-file "${APP_DIR}/.env" ps -q postgres)"
fi
if [[ -z "${container}" ]]; then
  echo "backup failed: the postgres container is not running" >&2
  exit 1
fi

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="${database}-${stamp}.dump"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

docker exec "${container}" pg_dump -U "${db_user}" -d "${database}" --format=custom --compress=6 \
  >"${work}/${name}"
# A truncated or corrupt archive fails here rather than at restore time.
docker exec -i "${container}" pg_restore --list <"${work}/${name}" >/dev/null
size="$(wc -c <"${work}/${name}" | tr -d ' ')"

if [[ -n "${out_dir}" ]]; then
  mkdir -p "${out_dir}"
  mv "${work}/${name}" "${out_dir}/${name}"
  echo "backup written: ${out_dir}/${name} (${size} bytes)"
  exit 0
fi

bucket="$(env_value BACKUPS_BUCKET)"
region="$(env_value AWS_REGION)"
if [[ -z "${bucket}" || -z "${region}" ]]; then
  echo "backup failed: BACKUPS_BUCKET or AWS_REGION missing from ${APP_DIR}/.env" >&2
  exit 1
fi
aws s3 cp --region "${region}" --only-show-errors "${work}/${name}" "s3://${bucket}/postgres/${name}"
echo "backup uploaded: s3://${bucket}/postgres/${name} (${size} bytes)"
put_metric BackupSucceeded 1
