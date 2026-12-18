import { z } from "zod";

export const CommentKindSchema = z.enum(["comment", "exclusion_request"]);
export const ExclusionStatusSchema = z.enum(["open", "approved", "declined"]);
export type ExclusionStatus = z.infer<typeof ExclusionStatusSchema>;

/** One entry in the thread under an expense or a payment. */
export const CommentSchema = z.object({
  id: z.uuid(),
  /** Null once the author has left the group. */
  authorId: z.uuid().nullable(),
  body: z.string(),
  kind: CommentKindSchema,
  /** Only on exclusion requests. */
  status: ExclusionStatusSchema.nullable(),
  resolvedById: z.uuid().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Comment = z.infer<typeof CommentSchema>;

export const CommentThreadSchema = z.object({
  comments: z.array(CommentSchema),
  /** Whether the caller may approve or decline exclusion requests on this expense. */
  canResolve: z.boolean(),
});
export type CommentThread = z.infer<typeof CommentThreadSchema>;

export const CommentBodySchema = z.object({
  body: z.string().trim().min(1, "Write something").max(1000),
});

/** "Leave me out" comes with an optional reason, shown in the thread. */
export const ExclusionRequestBodySchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

/** Comment count and any open "leave me out" requests, for list rows. */
export const ThreadSummarySchema = z.object({
  commentCount: z.int().min(0),
  /** Participants with an open request to be left out. */
  openRequests: z.array(z.uuid()),
});
export type ThreadSummary = z.infer<typeof ThreadSummarySchema>;
