#!/usr/bin/env bash
# Installs (or refreshes) the host's ops timers. Run as root by the deploy workflow after it
# unpacks infra/ops into /opt/billsplit/ops; safe to run on every deploy.
set -euo pipefail

OPS_DIR="$(cd "$(dirname "$0")" && pwd)"
chmod 755 "${OPS_DIR}"/*.sh
install -m 644 "${OPS_DIR}"/systemd/billsplit-*.service "${OPS_DIR}"/systemd/billsplit-*.timer \
  /etc/systemd/system/
systemctl daemon-reload
for unit in "${OPS_DIR}"/systemd/billsplit-*.timer; do
  systemctl enable --now "$(basename "${unit}")"
done
systemctl list-timers 'billsplit-*' --no-pager
