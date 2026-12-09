# 0003. Receipt extraction with Claude vision behind an OcrProvider

Date: 2026-11-09. Status: accepted. Updated 2026-12-09: two-step reads (below) replaced sending every receipt to `claude-opus-5-5`.

## Context

The core feature is turning a receipt photo into editable line items with quantities, prices, tax, tip and totals. Candidates: Tesseract (free, poor on receipts, no structure), AWS Textract AnalyzeExpense (purpose-built, returns line items, about $0.10 per page, weak on handwriting), and a vision-capable LLM returning a schema-validated JSON document.

## Decision

Use Claude through the official TypeScript SDK with structured outputs: the worker sends the re-encoded receipt image plus a short instruction and receives a `ReceiptExtraction` object validated by a shared Zod schema (merchant, date, currency, items with per-item confidence, subtotal, tax, tip, discounts, total). The worker checks that items plus adjustments reconcile with the printed total and marks the receipt `needs_review` when they do not. Token usage and cost are recorded per receipt. The call sits behind an `OcrProvider` interface with a fixture provider for tests and offline development, so Textract or a cheaper model can be swapped in without touching the pipeline.

### Two-step reads

Every receipt is read by `claude-haiku-5-5` first. `claude-sonnet-5-5` reads it again only when the first read is doubtful: the items do not add up to the printed total, or any row has less than high confidence.

Both signals are needed. On tilted photos Haiku sometimes put a price on the wrong row, and the items still added up, so the total check alone would have missed it. Across 30 simulated bad photos Haiku got 6 wrong, and the two signals together flagged all 6.

| Golden set                                | Model                | Receipts fully correct | Cost per receipt |
| ----------------------------------------- | -------------------- | ---------------------: | ---------------: |
| Clean (30)                                | Opus 5.5 only        |               30 of 30 |           $0.017 |
| Clean (30)                                | Two-step             |               30 of 30 |          $0.0004 |
| Tilted, blurred, dim and noisy (30)       | Haiku 5.5 only       |               24 of 30 |          $0.0009 |
| Tilted, blurred, dim and noisy (first 15) | Two-step (9 re-read) |               15 of 15 |           $0.006 |

The golden receipts are rendered images, not photographs, so real photos may score lower. Reproduce the second set with `pnpm eval:ocr -- --degrade`.

## Consequences

- Cost is well under a cent per receipt, cheaper than Textract, and tracked in the database (both reads counted).
- Accuracy is measured, not assumed: a golden set of 30 rendered receipts with expected JSON, and the numbers go in the README.
- Receipt images leave AWS for the inference call. Photos are stripped of EXIF metadata before upload and never contain account data, which is acceptable for this product.
- Model or provider changes are a configuration change plus a golden-set run.
