import Anthropic from "@anthropic-ai/sdk";
import type { Report } from "@billsplit/contracts";
import { SYSTEM_PROMPT, TOTAL_EXPENSES_TOOL, groupFacts, totalExpenses } from "./assistant.js";

export const ASSISTANT_MODEL = "claude-haiku-5-5" as const;
/** USD per 1M tokens for the model above (input, output). */
const RATES = { input: 0.1, output: 0.5 };
/** Tool rounds before the assistant must answer: a question needs one or two lookups. */
const MAX_ROUNDS = 4;
const REQUEST_TIMEOUT_MS = 30_000;

export interface AssistantAnswer {
  answer: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Estimated cost in micro-USD (1e-6 USD). */
  costMicroUsd: number;
}

export interface AssistantAsk {
  report: Report;
  askerId: string;
  question: string;
  today: string;
}

export interface AssistantProvider {
  readonly name: "claude" | "fixture";
  ask(input: AssistantAsk): Promise<AssistantAnswer>;
}

/** The model could not answer: busy, overloaded, refused or ran out of rounds. Not counted. */
export class AssistantUnavailableError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AssistantUnavailableError";
  }
}

type MessagesClient = Pick<Anthropic["messages"], "create">;

export class ClaudeAssistant implements AssistantProvider {
  readonly name = "claude" as const;
  private readonly client: { messages: MessagesClient };

  constructor(options: { apiKey?: string; client?: { messages: MessagesClient } }) {
    if (!options.client && !options.apiKey) {
      throw new Error("ClaudeAssistant needs an apiKey or a client");
    }
    this.client =
      options.client ?? new Anthropic({ apiKey: options.apiKey, timeout: REQUEST_TIMEOUT_MS });
  }

  async ask({ report, askerId, question, today }: AssistantAsk): Promise<AssistantAnswer> {
    const facts = groupFacts(report, askerId, today);
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
    let inputTokens = 0;
    let outputTokens = 0;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      // The last round offers no tool, so the model has to answer with what it has.
      const lastRound = round === MAX_ROUNDS - 1;
      let response: Anthropic.Message;
      try {
        response = await this.client.messages.create({
          model: ASSISTANT_MODEL,
          max_tokens: 4000,
          system: [
            { type: "text", text: SYSTEM_PROMPT },
            // The group data is the same for every round and every question until something
            // changes, so it is cached.
            {
              type: "text",
              text: `<group_data>\n${facts}\n</group_data>`,
              cache_control: { type: "ephemeral" },
            },
          ],
          ...(lastRound ? {} : { tools: [TOTAL_EXPENSES_TOOL] }),
          output_config: { effort: "low" },
          messages,
        });
      } catch (err) {
        if (
          err instanceof Anthropic.RateLimitError ||
          err instanceof Anthropic.InternalServerError
        ) {
          throw new AssistantUnavailableError(
            "The assistant is busy. Try again in a minute.",
            true,
          );
        }
        if (err instanceof Anthropic.APIConnectionError) {
          throw new AssistantUnavailableError("Could not reach the assistant. Try again.", true);
        }
        throw err;
      }
      inputTokens +=
        response.usage.input_tokens +
        (response.usage.cache_read_input_tokens ?? 0) +
        (response.usage.cache_creation_input_tokens ?? 0);
      outputTokens += response.usage.output_tokens;

      if (response.stop_reason === "refusal") {
        throw new AssistantUnavailableError("The assistant could not answer that one.", false);
      }
      const toolUses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
      );
      if (toolUses.length === 0 || response.stop_reason !== "tool_use") {
        const answer = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();
        if (!answer) {
          throw new AssistantUnavailableError("The assistant had no answer. Try rewording.", true);
        }
        return {
          answer,
          model: response.model,
          inputTokens,
          outputTokens,
          costMicroUsd: Math.round(inputTokens * RATES.input + outputTokens * RATES.output),
        };
      }

      messages.push({ role: "assistant", content: response.content });
      messages.push({
        role: "user",
        content: toolUses.map((t): Anthropic.ToolResultBlockParam => {
          const result =
            t.name === TOTAL_EXPENSES_TOOL.name
              ? totalExpenses(report, t.input)
              : { ok: false, text: `Unknown tool ${t.name}` };
          return {
            type: "tool_result",
            tool_use_id: t.id,
            content: result.text,
            ...(result.ok ? {} : { is_error: true }),
          };
        }),
      });
    }
    throw new AssistantUnavailableError("The assistant got stuck. Try a simpler question.", true);
  }
}

/**
 * No model: answers from the facts alone, so tests, CI and local runs cost nothing. Asking
 * about a total runs the same tool the model would.
 */
export class FixtureAssistant implements AssistantProvider {
  readonly name = "fixture" as const;

  ask({ report, askerId, question }: AssistantAsk): Promise<AssistantAnswer> {
    const me = report.people.find((p) => p.participantId === askerId);
    const spent = /how much .*(?:on|at|for) (.+?)\??$/i.exec(question);
    let answer: string;
    if (spent?.[1]) {
      answer = totalExpenses(report, { text: spent[1] }).text.split("\n")[0]!;
    } else if (me) {
      answer = `Your balance in ${report.groupName} is ${(me.balanceCents / 100).toFixed(2)} ${report.currency}.`;
    } else {
      answer = `${report.groupName} has ${report.expenses.length} expenses.`;
    }
    return Promise.resolve({
      answer,
      model: "fixture",
      inputTokens: 0,
      outputTokens: 0,
      costMicroUsd: 0,
    });
  }
}

export function createAssistant(env: {
  ASSISTANT_PROVIDER?: "claude" | "fixture" | "off" | undefined;
  ANTHROPIC_API_KEY?: string | undefined;
}): AssistantProvider | null {
  const kind = env.ASSISTANT_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "claude" : "off");
  if (kind === "off") return null;
  if (kind === "fixture") return new FixtureAssistant();
  if (!env.ANTHROPIC_API_KEY) throw new Error("ASSISTANT_PROVIDER=claude needs ANTHROPIC_API_KEY");
  return new ClaudeAssistant({ apiKey: env.ANTHROPIC_API_KEY });
}
