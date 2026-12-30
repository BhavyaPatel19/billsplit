# BillSplit

[![CI](https://github.com/BhavyaPatel19/billsplit/actions/workflows/ci.yml/badge.svg)](https://github.com/BhavyaPatel19/billsplit/actions/workflows/ci.yml)

Split bills with friends and roommates: photograph a receipt, let the app read the items, tap who had what (down to "one bite" of the fries), and settle up.

**Live: [3.13.207.26.sslip.io](https://3.13.207.26.sslip.io)** (one small ARM server on AWS, deployed from `main` by GitHub Actions)

[![Scanning a dinner receipt, a friend claiming items from a phone, splitting the rest and seeing each share](docs/images/demo.gif)](https://cdn.jsdelivr.net/gh/BhavyaPatel19/billsplit@2e4c3e0/docs/images/demo.mp4)

**[Watch the full demo (1 minute, 1080p)](https://cdn.jsdelivr.net/gh/BhavyaPatel19/billsplit@2e4c3e0/docs/images/demo.mp4)**: upload, live receipt reading, a friend claiming from a phone, splitting, settling up, and the roommate features. The people and the receipt are made up; the scan is a real one. The video shows the earlier design; the screenshots below show the current one.

## Why another bill splitter

Existing apps make you type every line and spread tax and tip evenly. BillSplit:

- reads the receipt photo and turns it into editable line items with confidence scores;
- lets each item be split equally, by exact amount, by percentage, or by shares, with tax, tip, discounts and fees allocated **proportionally** to what each person actually had;
- lets friends without an account claim their items from a link, and merges those placeholder people into real accounts when they join;
- keeps every receipt searchable, simplifies debts to the fewest transfers, and adds roommate features (recurring rent and utilities, room-weighted rent, away-day proration, move-out report).

## Features

| Area                     | What it does                                                                                                                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Receipts                 | Photo from the camera or library, shrunk on the device and uploaded straight to S3 (presigned), Claude vision OCR in a background worker (a small model first, a larger one only for doubtful reads), review editor, demo mode and a daily scan cap |
| Splitting                | Equal, exact, percentage, shares and "a bite of" splits; tax, tip, fees and discounts follow what each person had; integer cents with largest-remainder rounding                                                                                    |
| Friends without accounts | Claim links (no sign-up), live claims over SSE, placeholders that merge into real accounts with an audit log                                                                                                                                        |
| Settling up              | Balances, fewest-transfers settle-up plan, payments, activity feed, emails and weekly reminders with one-click unsubscribe                                                                                                                          |
| Household                | Recurring bills with pause, skip and catch-up; rent by room weight and days living there; utilities by days at home; shared pantry; move-out report (page, CSV, PDF)                                                                                |
| Search and insights      | Full-text search over expenses and receipt items; monthly totals per person and category                                                                                                                                                            |
| Multi-currency           | Bills in any currency, converted once with the day's ECB rate stored on the expense, so balances never drift                                                                                                                                        |
| Phone                    | Installs to the home screen and opens full screen; touch-sized buttons and fields                                                                                                                                                                   |
| Security                 | Argon2id passwords, email verification, TOTP two-factor with backup codes, passkeys, breached-password check, per-IP rate limits, nonce-based CSP, device list, data export, account deletion                                                       |
| Operations               | Optional Sentry with PII scrubbing, request ids, CloudWatch alarms, nightly backups with a weekly automated restore check, a runbook                                                                                                                |

## Screenshots

The app uses a warm "ink and paper" look: your balance prints on a receipt slip, each group has tabs for Expenses, Summary, Ask AI, Insights and Report, and dark mode follows your system. The people and amounts below are made up.

![Dashboard: a receipt slip with what you're owed and what you owe, next to your groups sorted by urgency](docs/images/dashboard.png)

|                                                                                                                                                                                                 |                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Group page with your balance slip, who pays whom, receipts and the expense list](docs/images/group.png) **Group:** your balance, the fewest payments to settle, and receipt scanning up front | ![Summary tab with where you stand, what's still to settle and a table of everyone](docs/images/summary.png) **Summary:** where you stand and who still has to pay |
| ![Review screen: the receipt photo next to its line items, each with a confidence level](docs/images/review.png) **Review:** the scanned lines are checked against the printed total            | ![Expense page with each person's share and the split of every item, tax and tip](docs/images/expense.png) **Split:** tax and tip follow what each person had      |
| ![Ask AI tab answering "Who still owes me, and how much?"](docs/images/ask.png) **Ask AI:** questions about the group, answered from its own numbers                                            | ![Insights tab with totals per person, per category and per month](docs/images/insights.png) **Insights:** monthly totals by person and category                   |
| ![Move-out report with final balances and CSV and PDF buttons](docs/images/report.png) **Move-out report:** the full history, as a page, CSV or PDF                                             | ![The group page in dark mode](docs/images/dark.png) **Dark mode:** the same layout on warm dark paper                                                             |
| ![The group page on a phone, with the bottom tab bar](docs/images/phone.png) **Phone:** a bottom bar with Home, Add and You                                                                     | ![A phone showing the claim page with three items tapped and a running share](docs/images/claim.png) **Claim:** friends tap what they had, without an account      |

## Architecture

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| C[Caddy]
  C --> W[Next.js web]
  C -->|/api| A[Hono API]
  W -->|server-side fetch| A
  B -->|presigned PUT| S3[(S3 receipts)]
  A --> P[(Postgres)]
  A -->|enqueue| V[(Valkey)]
  V --> K[BullMQ worker]
  K -->|image| S3
  K -->|vision| CL[Claude API]
  K --> P
  A -->|email| SES[SES]
  A -->|rates| FX[ECB rates]
```

One ARM EC2 host runs the whole stack with Docker Compose. Why that and not a managed service per piece: [ADR 0002](docs/adr/0002-single-ec2-compose.md).

## Design decisions

- [ADR 0001](docs/adr/0001-money-as-integer-cents.md): money is integer cents, never floats
- [ADR 0002](docs/adr/0002-single-ec2-compose.md): one EC2 host with Docker Compose
- [ADR 0003](docs/adr/0003-claude-vision-ocr.md): Claude vision for receipts, behind an `OcrProvider` interface
- [ADR 0004](docs/adr/0004-multi-currency-fx-snapshots.md): an FX snapshot per expense
- [Runbook](docs/runbook.md): deploy, rollback, alarms, restore, secrets

## Testing

| Suite                          |   Tests | What it covers                                                                                                  |
| ------------------------------ | ------: | --------------------------------------------------------------------------------------------------------------- |
| split-engine                   |     155 | Splits, allocation, proration, FX conversion; fast-check property tests (exact sums, one-cent bounds)           |
| api                            |     233 | Every route against real Postgres (Testcontainers): authorization, idempotency, concurrency, merges, two-factor |
| web                            |      70 | Form drafts, CSP, money and rate formatting                                                                     |
| worker, ocr, observability, db |      55 | Receipt pipeline, OCR parsing, PII scrubbing, migrations                                                        |
| e2e (Playwright)               | 2 specs | Sign-up to settle-up with a guest claim; two-factor and passkey sign-in                                         |
| load (k6)                      |   smoke | 5 users for 1 minute: p95 82 ms locally, 0% errors                                                              |

`pnpm check` runs lint, typecheck and the unit and integration suites; CI also boots the production images and runs the e2e and load tests against them.

## Repository layout

```
apps/api         Hono API (OpenAPI at /api/docs)
apps/web         Next.js app
docker/          Dockerfiles, local Compose stack, production Compose + Caddyfile
infra/terraform  AWS infrastructure (bootstrap + main module)
packages/split-engine  Exact-cents money math: splits, allocation, ledger, debt simplification
packages/contracts   Zod schemas shared by web, api and worker
packages/db      Drizzle schema, SQL migrations, migrator
packages/ocr     OCR providers (Claude vision, fixtures for tests and demo mode)
packages/queue   BullMQ queue definitions shared by api and worker
packages/storage S3 receipt storage
packages/observability  Sentry setup and PII scrubbing
packages/config  Shared tsconfig presets
apps/worker      Receipt OCR worker
docs/            ADRs and the production runbook
e2e/             Playwright end-to-end tests and the k6 smoke load test
```

## Local development

Requires Node 24, pnpm 12 (`corepack enable`) and Docker.

```bash
pnpm install
pnpm --filter @billsplit/contracts build
pnpm docker:up      # postgres, valkey, S3-compatible storage (RustFS), mailpit
pnpm dev            # api on :4000 (docs at /api/docs), web on :3000
pnpm check          # lint + typecheck + tests
pnpm docker:app     # build and run the production images locally
```

Consoles: S3 at http://localhost:9001, mail at http://localhost:8025.

Database tests start Postgres with Testcontainers. On Colima, point it at the socket first:
`export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`.

Receipt OCR accuracy is measured with `pnpm eval:ocr` (needs `ANTHROPIC_API_KEY`) on 30 rendered receipts: 100% of items, taxes, tips and totals correct, at about $0.0004 per receipt. Made to look like bad phone photos (`--degrade`, 15 receipts), they also score 100%, at about $0.006 each because more of them get a second read. These are generated images, so real photos may score lower. Details are in [ADR 0003](docs/adr/0003-claude-vision-ocr.md).

End-to-end and load tests run against a stack that is already up (CI boots the production images with `docker/compose.e2e.yml`: rate limits off, fixture OCR). They are not part of `pnpm check`.

```bash
pnpm --filter @billsplit/e2e exec playwright install chromium   # once
pnpm e2e            # Playwright: sign-up to settle-up, two-factor and passkeys
pnpm load:smoke     # k6 in Docker: 5 users for 1 minute, p95 < 500 ms, errors < 1%
```

Both default to the web app on http://localhost:3000 and Mailpit on :8025. Override with `E2E_BASE_URL` and `MAILPIT_URL` (Playwright; `E2E_CHANNEL=chrome` uses an installed Chrome) or `BASE_URL`, `ORIGIN` and `MAILPIT_URL` (k6; on macOS use `http://host.docker.internal:<port>` for the URLs and `ORIGIN=http://localhost:<port>`). Start the API with `RATE_LIMITS_ENABLED=false`.

## Deployment

BillSplit runs on AWS at [3.13.207.26.sslip.io](https://3.13.207.26.sslip.io). `terraform apply` creates the infrastructure and every push to `main` deploys:

- **Infrastructure as code:** [infra/terraform](infra/terraform) creates one ARM EC2 host, S3 buckets for receipts and backups, ECR, SSM Parameter Store secrets, a GitHub OIDC deploy role scoped to `main`, CloudWatch alarms and a monthly budget. There is no SSH port; access is through SSM Session Manager.
- **Production stack:** [docker/compose.prod.yml](docker/compose.prod.yml) runs Caddy with automatic HTTPS in front of the web app and API, with migrations as a one-shot service.
- **Continuous delivery:** [deploy.yml](.github/workflows/deploy.yml) builds arm64 images, pushes them to ECR, rolls the host through SSM Run Command and smoke-tests the deployed version. In a fork it stays skipped until an AWS deploy role is configured.
- **Verified on every push:** CI validates the Terraform, the production Compose file and the Caddyfile, then builds the production images, boots the whole stack, runs migrations, signs up a user through the web origin and checks the verification email arrives.

Expected running cost is about $20 a month. Step-by-step setup, secrets and rollback: [infra/README.md](infra/README.md).

To run the production images locally instead:

```bash
pnpm docker:app   # http://localhost:3000, mail at http://localhost:8025
```

## Roadmap

All seven sprints are done: scaffold and CI; accounts, groups and invites; the split engine and settle-up; receipts and OCR; guest claims and notifications; household mode; search, insights, multi-currency, security and observability.

The app is live on AWS, with nightly database backups and a weekly restore check.

## License

MIT
