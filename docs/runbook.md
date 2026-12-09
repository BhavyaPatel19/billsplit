# Runbook

How to operate BillSplit in production: one ARM EC2 host running Docker Compose behind Caddy, set up by [infra/terraform](../infra/terraform) and deployed by GitHub Actions. Setup from scratch is in [infra/README.md](../infra/README.md).

Most commands run on your Mac with the AWS CLI signed in through the browser (`aws login --profile billsplit`, then `export AWS_PROFILE=billsplit`; region `us-east-2`) from `infra/terraform`. Commands marked **(host)** run in a shell on the instance:

```bash
cd infra/terraform
ID=$(terraform output -raw instance_id)
aws ssm start-session --target "$ID"     # then: sudo -i && cd /opt/billsplit
alias dc='docker compose -f /opt/billsplit/compose.prod.yml --env-file /opt/billsplit/.env'   # (host)
```

| Where                    | What                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `/opt/billsplit`         | `compose.prod.yml`, `Caddyfile`, `.env` (rendered from SSM on every deploy), `ops/`                |
| `/opt/billsplit/ops`     | [infra/ops](../infra/ops): backup, restore check, health probe, systemd timers                     |
| SSM `/billsplit/prod/*`  | secrets and runtime configuration                                                                  |
| S3 `billsplit-backups-*` | `postgres/<db>-<UTC time>.dump`, nightly, kept `backup_retention_days` (30); `keep/` never expires |
| CloudWatch Logs          | `/billsplit/{api,web,worker,caddy,postgres}`, 30 days                                              |
| SNS `billsplit-alerts`   | emails `alert_email` about every alarm below                                                       |

## Deploy

Merging to `main` deploys: after CI passes, [deploy.yml](../.github/workflows/deploy.yml) builds arm64 images tagged with the commit SHA, pushes them to ECR, renders `.env` from SSM, installs `ops/` and its timers, runs `docker compose up -d --wait` on the host through SSM Run Command (the `migrate` service applies new migrations before the API starts), and waits until `https://<app_host>/api/healthz` reports the new version.

To deploy by hand: **Actions → Deploy → Run workflow** with `image_tag` empty (builds the current `main`), or `gh workflow run deploy.yml`.

Check what is running:

```bash
curl -s https://<app_host>/api/healthz     # {"status":"ok","version":"<sha>",...}
dc ps                                      # (host)
```

## Rollback

Re-run the deploy with an earlier image: **Actions → Deploy → Run workflow**, `image_tag` = the previous good commit SHA (`gh workflow run deploy.yml -f image_tag=<sha>`). Nothing is rebuilt; ECR keeps the last 10 images.

Migrations only move forward. Every migration so far only adds tables and columns, so older images run fine on a newer schema. If a release ever needs a destructive migration, restore the pre-deploy backup instead (below), or write a forward fix.

## Logs

Every API request logs one JSON line with `requestId`, `method`, `path` (claim, invite, unsubscribe and reset tokens replaced by `:token`), `route`, `status` and `durationMs`. Bodies, cookies, headers and query strings are never logged. Error responses include the same `requestId`, and it is sent back in the `X-Request-Id` header, so a user's report can be matched to its log line and its Sentry event (tag `request_id`).

```bash
aws logs tail /billsplit/api --follow --format short
aws logs tail /billsplit/api --since 1h --filter-pattern '{ $.requestId = "<id>" }'
aws logs tail /billsplit/api --since 1h --filter-pattern '{ $.status >= 500 }'
aws logs tail /billsplit/worker --since 30m
aws logs tail /billsplit/caddy --since 10m      # access log, TLS and certificate messages
dc logs --tail 100 -f api                       # (host) Docker keeps a local copy as well
```

Slowest routes in the last hour (CloudWatch Logs Insights, console or CLI):

```
fields route, durationMs | filter msg = "request" | stats avg(durationMs), pct(durationMs, 95), count() by route | sort by pct(durationMs, 95) desc
```

## Error tracking (Sentry)

Optional and off until a DSN exists. With `SENTRY_DSN` set, the API, the worker, the Next.js server and the browser report unexpected errors (not 4xx answers) to one Sentry project, tagged `service` = `api`, `worker`, `web` or `web-client`. Events are scrubbed before they leave the process: no bodies, cookies, auth headers, query strings, emails, IPs or link tokens, and tracing is off.

To turn it on: create a free Sentry project (platform Next.js; one project for all services), copy its DSN, then

```bash
aws ssm put-parameter --name /billsplit/prod/SENTRY_DSN --type SecureString --overwrite --value "https://<key>@o<n>.ingest.us.sentry.io/<project>"
```

and redeploy (re-render `.env`, see [Rotate secrets](#rotate-secrets)). The web CSP then allows the DSN's ingest origin in `connect-src`. To turn it off, set the parameter back to `CHANGE_ME` and redeploy.

## Rotate secrets

Secrets live only in SSM Parameter Store. After changing one, redeploy the running version so `.env` is rendered again and the affected containers are recreated:

```bash
SHA=$(curl -s https://<app_host>/api/healthz | jq -r .version)
gh workflow run deploy.yml -f image_tag="$SHA"
```

| Secret                                      | How                                                                                                                                                                                                                                                               |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                         | Create a new key in the Anthropic console, `put-parameter`, redeploy, then revoke the old key.                                                                                                                                                                    |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Add a new secret to the OAuth client in Google Cloud, `put-parameter`, redeploy, delete the old one.                                                                                                                                                              |
| `SENTRY_DSN`                                | In Sentry: Project settings → Client Keys → generate a new key, `put-parameter`, redeploy, disable the old key.                                                                                                                                                   |
| `POSTGRES_PASSWORD`                         | Postgres reads it only when the volume is first created, so change the role first, then SSM, then redeploy (see below). Use hex: the password is part of `DATABASE_URL`.                                                                                          |
| `BETTER_AUTH_SECRET`                        | **Emergency only.** It signs sessions and encrypts two-factor secrets and backup codes. A new value signs everyone out, and people with two-factor turned on cannot finish signing in until their two-factor is reset (below). Rotate only if it may have leaked. |

`POSTGRES_PASSWORD`:

```bash
NEW=$(openssl rand -hex 24)
# (host) the app keeps working on its pooled connections meanwhile
dc exec -T postgres psql -U billsplit -d billsplit -c "alter role billsplit with password '$NEW'"
aws ssm put-parameter --name /billsplit/prod/POSTGRES_PASSWORD --type SecureString --overwrite --value "$NEW"
# then redeploy as above
```

`BETTER_AUTH_SECRET` (after a suspected leak):

```bash
aws ssm put-parameter --name /billsplit/prod/BETTER_AUTH_SECRET --type SecureString --overwrite --value "$(openssl rand -base64 32)"
# redeploy, then (host) reset two-factor so those people can sign in with their password and set it up again
dc exec -T postgres psql -U billsplit -d billsplit -c "begin; delete from two_factors; update users set two_factor_enabled = false; commit;"
```

Passkeys are not affected. GitHub holds no AWS keys (deploys use OIDC), so there is nothing to rotate there.

## Backups and restore

**What runs.** `billsplit-backup.timer` dumps Postgres every night at 03:30 UTC (`pg_dump --format=custom`), checks the archive with `pg_restore --list`, uploads it to `s3://<backups bucket>/postgres/` and pushes `BillSplit/BackupSucceeded`. [Backup restore check](../.github/workflows/restore-check.yml) runs every Monday (or by hand) and restores the newest dump on the host into a throwaway Postgres container with no network, then checks the migrations table, the core tables and row counts ([restore-check.sh](../infra/ops/restore-check.sh)). It never touches the production database. CI runs the same two scripts against its boot-test stack on every PR.

```bash
systemctl list-timers 'billsplit-*'                 # (host) next and last runs
journalctl -u billsplit-backup --since -2d          # (host)
systemctl start billsplit-backup.service            # (host) back up now
aws s3 ls s3://<backups bucket>/postgres/ | tail
gh workflow run restore-check.yml                   # prove the newest dump restores
```

Check any dump on your own machine (Docker needed; nothing else is touched):

```bash
aws s3 cp s3://<backups bucket>/postgres/<name>.dump .
infra/ops/restore-check.sh --file <name>.dump
```

**Restore production from a backup.** This replaces the live database. Rehearse with `restore-check.sh` first.

```bash
# (host) everything below
cd /opt/billsplit
B=$(grep ^BACKUPS_BUCKET= .env | cut -d= -f2-)
systemctl start billsplit-backup.service                   # 1. a backup of the current state, in case
aws s3 ls "s3://$B/postgres/" | tail                       # 2. choose a dump
aws s3 cp "s3://$B/postgres/<name>.dump" /tmp/restore.dump
ops/restore-check.sh --file /tmp/restore.dump              # 3. prove it restores
dc stop web api worker                                     # 4. stop everything that writes
dc exec -T postgres psql -U billsplit -d postgres -v ON_ERROR_STOP=1 \
  -c "drop database billsplit with (force)" -c "create database billsplit owner billsplit"
dc exec -T postgres pg_restore -U billsplit -d billsplit --no-owner --exit-on-error < /tmp/restore.dump
dc up -d --wait                                            # 5. migrate applies anything newer, then the app starts
rm /tmp/restore.dump
```

Receipt photos live in S3 (versioned, 30 days of old versions) and are not part of the dump.

## Alarms

All alarms email `alert_email` through SNS when they fire and again when they recover. Six CloudWatch alarms plus the AWS Budgets alert, all within the free tier. List what is firing:

```bash
aws cloudwatch describe-alarms --state-value ALARM --query 'MetricAlarms[].[AlarmName,StateReason]' --output text
```

### status-check-failed

`billsplit-status-check-failed`: EC2's instance or system status check failed for 2 minutes. Missing data also counts, so it fires while the instance is stopped.

1. `aws ec2 describe-instance-status --instance-ids "$ID" --include-all-instances`.
2. **System** check failing (AWS hardware or network): stop and start the instance (not reboot), which moves it to healthy hardware. The root volume and Elastic IP stay. `aws ec2 stop-instances --instance-ids "$ID"`, wait for `stopped`, then `start-instances`.
3. **Instance** check failing (our OS: out of memory, full disk, kernel): `aws ec2 get-console-output --instance-id "$ID" --latest --output text | tail -50`, then `aws ec2 reboot-instances --instance-ids "$ID"`.
4. Never terminate it: the Postgres volume lives on the root disk. Docker restarts the stack on boot (`restart: unless-stopped`).

### cpu-high

`billsplit-cpu-high`: average CPU above 80% for 15 minutes. A t4g.small also has a CPU credit balance; long busy periods drain it and then everything slows down.

1. `docker stats --no-stream` (host) to find the container.
2. Worker: receipt images are resized with sharp. Look for a burst of uploads in `/billsplit/worker` and `/billsplit/api` logs (`route = "/api/groups/:id/receipts"`). Lower `WORKER_CONCURRENCY` in `compose.prod.yml` if needed.
3. API: look for one client hammering the API (Caddy log, or `{ $.status = 429 }` in the API log; per-IP rate limits apply).
4. If it is real load, raise `instance_type` (e.g. `t4g.medium`) and `terraform apply`; the instance restarts.

### memory-high

`billsplit-memory-high`: more than 90% of the 2 GB in use for 15 minutes (CloudWatch agent).

1. `docker stats --no-stream` and `free -m` (host).
2. A container growing without bound: restart it (`dc restart worker`) and note the version to investigate. Valkey is capped at 128 MB.
3. If it is steady growth from real use, move to `t4g.medium`.
4. No data in this alarm (state `INSUFFICIENT_DATA`) means the CloudWatch agent is not running: `systemctl status amazon-cloudwatch-agent` (host).

### disk-high

`billsplit-disk-high`: the root volume is more than 85% full (CloudWatch agent). It holds Docker images and the Postgres data.

1. `df -h /` and `docker system df` (host).
2. Old images: `docker image prune -af` (host; running images are kept). Container logs are already capped at 3 × 10 MB each.
3. Postgres growing: `dc exec -T postgres psql -U billsplit -d billsplit -c "select pg_size_pretty(pg_database_size('billsplit'))"`.
4. To grow the disk: raise `root_volume_gb` and `terraform apply` (gp3 grows online), then `sudo xfs_growfs -d /` (host).

### app-unhealthy

`billsplit-app-unhealthy`: the host's probe could not get a 200 from `https://<app_host>/api/readyz` for 3 of the last 5 minutes, or the probe stopped reporting. Readiness covers DNS, TLS, Caddy, the API and Postgres. Expect it once after the first `terraform apply`, until the first deploy installs the probe.

1. `curl -sv https://<app_host>/api/readyz` from your Mac. The body lists each check (`postgres: ok/false`).
2. `dc ps` (host): anything restarting or unhealthy? Then `aws logs tail /billsplit/api --since 15m`.
3. Right after a deploy: roll back (above).
4. TLS errors: `aws logs tail /billsplit/caddy --since 30m` (Let's Encrypt rate limits, DNS not pointing at the Elastic IP).
5. Postgres down: `dc logs --tail 100 postgres`; a full disk is the usual cause (see disk-high).
6. The site works but the alarm still fires: the probe is not reporting. `systemctl status billsplit-health.timer` and `journalctl -u billsplit-health --since -10m` (host).

### backup-missing

`billsplit-backup-missing`: no backup succeeded in the last 26 hours. Expect it after the first `terraform apply` until the first nightly run.

1. `journalctl -u billsplit-backup --since -2d` (host) for the error.
2. Usual causes: Postgres not running, disk full (the dump is written to `/tmp` first), or S3/IAM errors.
3. Run it again: `systemctl start billsplit-backup.service`, then check `aws s3 ls s3://<backups bucket>/postgres/ | tail -3`.

### Budget

AWS Budgets emails at 80% of the $25 monthly budget (actual) and 100% (forecast). Open Cost Explorer grouped by service. The usual fix is to destroy the stack while it is not needed (below).

## Destroy and recreate (to save cost)

The stack costs about $20 a month while it runs. Destroying it keeps the Terraform state bucket (bootstrap module), and with the steps below also the backups, the receipt photos and the secrets, so it can come back later with the same data. Run from `infra/terraform`.

**Destroy**

```bash
# 1. A final backup, copied to keep/ (which never expires)
B=$(terraform output -raw backups_bucket); R=$(terraform output -raw receipts_bucket)
aws ssm send-command --instance-ids "$ID" --document-name AWS-RunShellScript \
  --parameters 'commands=["systemctl start billsplit-backup.service"]'
sleep 60   # until the new dump shows up in: aws s3 ls "s3://$B/postgres/" | tail -1
LAST=$(aws s3 ls "s3://$B/postgres/" | sort | tail -1 | awk '{print $4}')
aws s3 cp "s3://$B/postgres/$LAST" "s3://$B/keep/$LAST"

# 2. Note the bucket suffix, then make Terraform forget what must survive: the suffix, both
#    buckets with their settings (encryption, public access block, lifecycle, ...) and the secrets
terraform state show random_id.suffix | grep b64_url        # write this value down
terraform state rm random_id.suffix 'aws_ssm_parameter.secret' \
  $(terraform state list | grep -E '^aws_s3_bucket[a-z_]*\.(backups|receipts)$')

# 3. Destroy the rest (instance, Elastic IP, ECR, alarms, logs, roles, ...)
terraform destroy
```

Kept: both buckets with their settings (and the backups' 30-day expiry for `postgres/`), every secret in SSM, the state bucket. Gone: the instance and its disk, ECR images (rebuilt on deploy), CloudWatch logs and alarms. What is kept costs cents a month.

**Recreate**

```bash
terraform import random_id.suffix <b64_url>
terraform import aws_s3_bucket.backups  "$B"
terraform import aws_s3_bucket.receipts "$R"
for s in POSTGRES_PASSWORD BETTER_AUTH_SECRET ANTHROPIC_API_KEY GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET SENTRY_DSN; do
  terraform import "aws_ssm_parameter.secret[\"$s\"]" "/billsplit/prod/$s"
done
terraform apply          # new instance and Elastic IP: the sslip.io hostname changes
```

The bucket settings (encryption, public access block, lifecycle, CORS for the new hostname) are simply applied again to the existing buckets; only the buckets themselves need importing.

Then update the repository variables `AWS_INSTANCE_ID` and `APP_HOST` (and the DuckDNS IP if used), confirm the new SNS subscription email, run the deploy workflow, and restore the kept dump with the steps in [Restore production from a backup](#backups-and-restore), using `s3://$B/keep/$LAST`. The restored data needs the same `BETTER_AUTH_SECRET` (kept above) to read two-factor secrets.
