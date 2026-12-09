# Shared helpers for the host ops scripts. Sourced, not executed.
# shellcheck shell=bash

APP_DIR="${APP_DIR:-/opt/billsplit}"
METRICS_NAMESPACE="BillSplit"

# When started through SSM Run Command, this variable can point the AWS CLI at the account's default
# host-management role. Without it the CLI uses the instance profile, which has our permissions.
unset AWS_SHARED_CREDENTIALS_FILE

# Reads one key from the deploy-rendered .env without sourcing it (values may contain spaces
# and angle brackets, e.g. EMAIL_FROM).
env_value() {
  local key="$1"
  grep -m1 "^${key}=" "${APP_DIR}/.env" 2>/dev/null | cut -d= -f2- || true
}

# Pushes one data point to CloudWatch. Failures are logged, not fatal: a missing data point is
# itself what the alarms treat as failing.
put_metric() {
  local name="$1" value="$2" region
  region="$(env_value AWS_REGION)"
  aws cloudwatch put-metric-data --region "${region}" --namespace "${METRICS_NAMESPACE}" \
    --metric-name "${name}" --value "${value}" --unit Count ||
    echo "warning: could not push metric ${name}" >&2
}
