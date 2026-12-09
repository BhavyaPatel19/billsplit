import { ClaudeOcrProvider, ESCALATION_CLAUDE_OCR_MODEL, type ClaudeOcrOptions } from "./claude.js";
import { EscalatingOcrProvider } from "./escalating.js";
import { FixtureOcrProvider, type FixtureOcrOptions } from "./fixture.js";
import type { OcrProvider } from "./types.js";

export {
  ClaudeOcrProvider,
  DEFAULT_CLAUDE_OCR_MODEL,
  ESCALATION_CLAUDE_OCR_MODEL,
  SERVER_FALLBACK_BETA,
  type BetaMessagesParser,
  type ClaudeOcrOptions,
} from "./claude.js";
export { EscalatingOcrProvider, needsSecondLook } from "./escalating.js";
export { FixtureOcrProvider, type FixtureOcrOptions } from "./fixture.js";
export { ratesForModel, summarizeBetaUsage } from "./pricing.js";
export {
  GoldenReceiptCaseSchema,
  aggregateEvalResults,
  labelSimilarity,
  normalizeItemLabel,
  scoreReceiptExtraction,
  type EvalSummary,
  type GoldenReceiptCase,
  type ReceiptEvalCaseResult,
  type ReceiptEvalScore,
} from "./eval.js";
export { reconcileReceiptExtraction } from "./reconcile.js";
export { RECEIPT_SAMPLE_EXTRACTIONS, getReceiptSample, renderSampleReceiptSvg } from "./samples.js";
export {
  OcrParseError,
  OcrRefusalError,
  type OcrExtractInput,
  type OcrImageMediaType,
  type OcrProvider,
  type OcrResult,
  type OcrUsage,
} from "./types.js";

export interface CreateOcrProviderOptions {
  /** Explicitly choose a backend; defaults to `"claude"` when `apiKey` is present, else `"fixture"`. */
  provider?: "claude" | "fixture";
  apiKey?: string;
  /** Setting `model` here uses that model alone, without a second read of doubtful receipts. */
  claude?: Omit<ClaudeOcrOptions, "apiKey">;
  fixture?: FixtureOcrOptions;
}

export function createOcrProvider(options: CreateOcrProviderOptions = {}): OcrProvider {
  const kind = options.provider ?? (options.apiKey ? "claude" : "fixture");
  if (kind === "fixture") {
    return new FixtureOcrProvider(options.fixture);
  }
  const claude = {
    ...options.claude,
    ...(options.apiKey ? { apiKey: options.apiKey } : {}),
  };
  const first = new ClaudeOcrProvider(claude);
  if (claude.model) return first;
  return new EscalatingOcrProvider(
    first,
    new ClaudeOcrProvider({ ...claude, model: ESCALATION_CLAUDE_OCR_MODEL }),
  );
}
