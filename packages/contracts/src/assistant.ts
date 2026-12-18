import { z } from "zod";

export const ASSISTANT_QUESTION_MAX = 500;

export const AskBodySchema = z.object({
  question: z.string().trim().min(1, "Ask a question").max(ASSISTANT_QUESTION_MAX),
});
export type AskBody = z.infer<typeof AskBodySchema>;

export const AssistantExchangeSchema = z.object({
  id: z.uuid(),
  question: z.string(),
  answer: z.string(),
  createdAt: z.iso.datetime(),
});
export type AssistantExchange = z.infer<typeof AssistantExchangeSchema>;

/** What the ask box needs: is it on, how many questions are left, and my recent ones here. */
export const AssistantStateSchema = z.object({
  available: z.boolean(),
  limit: z.number().int(),
  remainingToday: z.number().int(),
  /** My questions in this group, newest first. */
  history: z.array(AssistantExchangeSchema),
});
export type AssistantState = z.infer<typeof AssistantStateSchema>;

export const AskResponseSchema = z.object({
  exchange: AssistantExchangeSchema,
  remainingToday: z.number().int(),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;
