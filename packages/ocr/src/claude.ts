import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ReceiptExtractionSchema } from "@billsplit/contracts";
import { summarizeBetaUsage } from "./pricing.js";
import {
  OcrParseError,
  OcrRefusalError,
  type OcrExtractInput,
  type OcrProvider,
  type OcrResult,
} from "./types.js";

export const DEFAULT_CLAUDE_OCR_MODEL = "claude-haiku-5-5" as const;
/** Re-reads the receipts the default model is unsure about. */
export const ESCALATION_CLAUDE_OCR_MODEL = "claude-sonnet-5-5" as const;
/** A scan takes a few seconds; the SDK default of 10 minutes would leave a stuck one hanging. */
const REQUEST_TIMEOUT_MS = 60_000;
export const SERVER_FALLBACK_BETA = "server-side-fallback-2026-07-01" as const;

const SYSTEM_PROMPT = [
  "You extract structured data from receipt and bill images.",
  "Report all money values as integers in minor currency units (cents for USD, EUR, etc.).",
  "For each line item, totalPriceCents is the line total as printed; unitPriceCents is null unless explicitly printed.",
  "Report discountCents as a positive magnitude if a discount is subtracted from the subtotal.",
  "Photos are often tilted or curved. Follow the slope of each printed row so every price stays with the item on its own row.",
  "Set confidence to low for blurry, cut-off, or ambiguous rows; medium if partially guessed; high when crisp.",
  "Never invent illegible or missing totals: return null for any field not clearly readable.",
].join(" ");

export type BetaMessagesParser = Pick<Anthropic["beta"]["messages"], "parse">;

type OcrEffort = NonNullable<Anthropic.Beta.BetaOutputConfig["effort"]>;

export interface ClaudeOcrOptions {
  apiKey?: string;
  model?: string;
  /** How much the model thinks before answering. */
  effort?: OcrEffort;
  maxTokens?: number;
  /** Override for tests or custom client instances (proxies, custom timeouts). */
  client?: { beta: { messages: BetaMessagesParser } };
}

/** Haiku has no server-side fallback model to retry a refusal on; larger models do. */
function supportsServerFallback(model: string): boolean {
  return !model.startsWith("claude-haiku");
}

/**
 * Vision OCR provider backed by Anthropic's Messages API with structured Zod outputs, and
 * server-side fallback routing on the models that support it.
 */
export class ClaudeOcrProvider implements OcrProvider {
  readonly name = "claude" as const;
  private readonly client: { beta: { messages: BetaMessagesParser } };
  private readonly model: string;
  private readonly effort: OcrEffort;
  private readonly maxTokens: number;

  constructor(options: ClaudeOcrOptions = {}) {
    if (!options.client && !options.apiKey) {
      throw new Error("ClaudeOcrProvider requires either an apiKey or a preconfigured client");
    }
    this.client =
      options.client ?? new Anthropic({ apiKey: options.apiKey, timeout: REQUEST_TIMEOUT_MS });
    this.model = options.model ?? DEFAULT_CLAUDE_OCR_MODEL;
    this.effort = options.effort ?? "low";
    // Thinking counts towards this cap, so leave room for a long receipt on top of it.
    this.maxTokens = options.maxTokens ?? 16_000;
  }

  async extract(input: OcrExtractInput): Promise<OcrResult> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: this.maxTokens,
      ...(supportsServerFallback(this.model)
        ? { betas: [SERVER_FALLBACK_BETA], fallbacks: "default" as const }
        : {}),
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: input.mediaType,
                data: input.image.toString("base64"),
              },
            },
            {
              type: "text",
              text: "Extract the structured receipt data from this image.",
            },
          ],
        },
      ],
      output_config: {
        effort: this.effort,
        format: betaZodOutputFormat(ReceiptExtractionSchema),
      },
    });

    if (response.stop_reason === "refusal") {
      throw new OcrRefusalError("The model refused to process this image", {
        category: response.stop_details?.category ?? null,
        explanation: response.stop_details?.explanation ?? null,
      });
    }

    if (!response.parsed_output) {
      throw new OcrParseError(
        `OCR response ended (${response.stop_reason ?? "unknown"}) without a structured receipt`,
      );
    }

    const { servingModel, usage } = summarizeBetaUsage(this.model, response.model, response.usage);
    return {
      extraction: response.parsed_output,
      model: servingModel,
      provider: this.name,
      usage,
    };
  }
}
