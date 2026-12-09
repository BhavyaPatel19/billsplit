import type { ReceiptExtraction } from "@billsplit/contracts";
import { reconcileReceiptExtraction } from "./reconcile.js";
import {
  OcrParseError,
  OcrRefusalError,
  type OcrExtractInput,
  type OcrProvider,
  type OcrResult,
} from "./types.js";

/**
 * Whether a cheap first read needs a second look. The total alone is not enough: on a tilted photo
 * a model can put a price on the wrong row, and the items still add up. Those rows come back with
 * less than high confidence, so both signals count.
 */
export function needsSecondLook(extraction: ReceiptExtraction): boolean {
  return (
    !reconcileReceiptExtraction(extraction).matches ||
    extraction.items.some((item) => item.confidence !== "high")
  );
}

/**
 * Reads every receipt with a cheap provider and repeats only the doubtful ones with a stronger,
 * more expensive one. Reported usage covers both reads.
 */
export class EscalatingOcrProvider implements OcrProvider {
  readonly name: OcrProvider["name"];

  constructor(
    private readonly first: OcrProvider,
    private readonly second: OcrProvider,
  ) {
    this.name = first.name;
  }

  async extract(input: OcrExtractInput): Promise<OcrResult> {
    let draft: OcrResult;
    try {
      draft = await this.first.extract(input);
    } catch (err) {
      // No usable answer, so the stronger model decides. Network and rate-limit errors are left
      // to the job queue's retries.
      if (err instanceof OcrParseError || err instanceof OcrRefusalError) {
        return this.second.extract(input);
      }
      throw err;
    }
    if (!needsSecondLook(draft.extraction)) return draft;

    let final: OcrResult;
    try {
      final = await this.second.extract(input);
    } catch {
      // The draft is still useful: its doubtful rows are marked for the person to check.
      return draft;
    }
    return {
      ...final,
      usage: {
        inputTokens: draft.usage.inputTokens + final.usage.inputTokens,
        outputTokens: draft.usage.outputTokens + final.usage.outputTokens,
        cacheCreationInputTokens:
          draft.usage.cacheCreationInputTokens + final.usage.cacheCreationInputTokens,
        cacheReadInputTokens: draft.usage.cacheReadInputTokens + final.usage.cacheReadInputTokens,
        costMicroUsd: draft.usage.costMicroUsd + final.usage.costMicroUsd,
      },
    };
  }
}
