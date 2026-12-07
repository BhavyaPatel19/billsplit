# 0004. Bills in other currencies are converted once, with a frozen FX snapshot

Date: 2026-12-07. Status: accepted.

## Context

Trips mix currencies: the flat is in dollars, dinner in Lisbon is in euros. Balances and settle-up need one currency per group, and they must not drift: if Ana owed Bo $36.01 for that dinner yesterday, she owes $36.01 today, whatever the euro did overnight. Rounding must stay exact (ADR 0001), and the rate source has to be free and need no sign-up.

## Decision

- **One currency per group.** Shares, payments and balances are stored and summed in it. The owner can change it only while the group has no live expense, payment or pantry run (409 afterwards); changing it later would silently relabel every stored amount.
- **Split first, then convert the total once.** A bill in another currency is split by the engine in its own currency, exactly as today. Its total is converted once with exact integer arithmetic (rates are decimal strings, never floats; halves round away from zero), and that converted total is shared out in proportion to each person's original share with largest remainder (`convertAllocation` in the split engine). So the converted shares add up to the converted total exactly, each is within one minor unit of its own conversion, and the payer is credited with exactly the converted total. Currencies with different minor units (JPY 0, BHD 3) are handled.
- **A snapshot per expense version and per payment**: original currency and amount, rate, source (`ecb` or `manual`) and as-of date, stored next to the converted amounts. Balances read only the converted shares, so they never change when rates move. An edit that keeps the currency (and sends no rate) reuses the previous version's snapshot; a new rate is taken only when the currency changes or someone types one in.
- **Rate source**: ECB reference rates through Frankfurter (`api.frankfurter.dev`, no key, about 30 currencies), behind an `FxProvider` interface like `OcrProvider`. A fixture provider serves fixed rates in tests, which never call the network. Rates are cached in Postgres (`fx_rates`) per currency pair and requested day, so the rate the form previews (`GET /groups/:id/fx`) is the rate the expense is saved with, and the public API is asked at most once a day per pair. Expenses use the rate for their date (the last business day on or before it); payments use today's.
- **When the source fails**, the API answers `503` with `details.code = "fx_unavailable"` (or `422 fx_unsupported` for a currency the ECB does not publish, or a date before 1999-01-04). The client can always send `fxRate` to use a rate typed in by hand instead; the form offers that field when a lookup fails. Rates already cached keep working during an outage.
- Currency codes are checked against a fixed ISO 4217 list; rates must be positive plain decimals with at most 12 digits either side of the point.

## Consequences

- No float ever touches money, and replaying a stored snapshot gives the same cents every time.
- Expense detail shows items in the bill's own currency, and the converted total and shares in the group's.
- A day's rate is cached at first use. Before the ECB publishes (around 16:00 CET) "today" means the previous business day's rate, and it stays that for the rest of the day.
- Currencies outside the ECB list need a typed-in rate.
