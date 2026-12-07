CREATE TYPE "public"."expense_category" AS ENUM('groceries', 'rent', 'utilities', 'dining', 'transport', 'other');--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "category" "expense_category" DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, description || ' ' || coalesce(jsonb_path_query_array(input, '$.items[*].name')::text, ''))) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce(ocr->>'merchant', '') || ' ' || coalesce(jsonb_path_query_array(ocr, '$.items[*].description')::text, ''))) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "expense_versions_search_idx" ON "expense_versions" USING gin ("search");--> statement-breakpoint
CREATE INDEX "receipts_search_idx" ON "receipts" USING gin ("search");