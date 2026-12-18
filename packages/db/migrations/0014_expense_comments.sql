CREATE TYPE "public"."comment_kind" AS ENUM('comment', 'exclusion_request');--> statement-breakpoint
CREATE TYPE "public"."exclusion_status" AS ENUM('open', 'approved', 'declined');--> statement-breakpoint
CREATE TABLE "expense_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"expense_id" uuid,
	"settlement_id" uuid,
	"author_participant_id" uuid,
	"body" text NOT NULL,
	"kind" "comment_kind" DEFAULT 'comment' NOT NULL,
	"status" "exclusion_status",
	"resolved_by_participant_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_comments_one_subject" CHECK (("expense_comments"."expense_id" is null) <> ("expense_comments"."settlement_id" is null)),
	CONSTRAINT "expense_comments_request_on_expense" CHECK ("expense_comments"."kind" = 'comment' or ("expense_comments"."expense_id" is not null and "expense_comments"."status" is not null)),
	CONSTRAINT "expense_comments_status_only_on_requests" CHECK ("expense_comments"."kind" = 'exclusion_request' or "expense_comments"."status" is null),
	CONSTRAINT "expense_comments_body_length" CHECK (char_length("expense_comments"."body") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_settlement_id_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_author_participant_id_participants_id_fk" FOREIGN KEY ("author_participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_resolved_by_participant_id_participants_id_fk" FOREIGN KEY ("resolved_by_participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_comments_expense_idx" ON "expense_comments" USING btree ("expense_id","created_at");--> statement-breakpoint
CREATE INDEX "expense_comments_settlement_idx" ON "expense_comments" USING btree ("settlement_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_comments_one_open_request_uidx" ON "expense_comments" USING btree ("expense_id","author_participant_id") WHERE "expense_comments"."kind" = 'exclusion_request' and "expense_comments"."status" = 'open';