CREATE TABLE "fx_rates" (
	"base" char(3) NOT NULL,
	"quote" char(3) NOT NULL,
	"day" date NOT NULL,
	"rate" numeric(24, 12) NOT NULL,
	"as_of" date NOT NULL,
	"source" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fx_rates_base_quote_day_pk" PRIMARY KEY("base","quote","day"),
	CONSTRAINT "fx_rates_rate_positive" CHECK ("fx_rates"."rate" > 0)
);
--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "original_total_cents" bigint;--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "original_currency" char(3);--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "fx_rate" numeric(24, 12);--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "fx_source" text;--> statement-breakpoint
ALTER TABLE "expense_versions" ADD COLUMN "fx_as_of" date;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "original_amount_cents" bigint;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "original_currency" char(3);--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "fx_rate" numeric(24, 12);--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "fx_source" text;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "fx_as_of" date;--> statement-breakpoint
ALTER TABLE "expense_versions" ADD CONSTRAINT "expense_versions_fx_rate_positive" CHECK ("expense_versions"."fx_rate" is null or "expense_versions"."fx_rate" > 0);--> statement-breakpoint
ALTER TABLE "expense_versions" ADD CONSTRAINT "expense_versions_fx_complete" CHECK (("expense_versions"."original_currency" is null) = ("expense_versions"."fx_rate" is null));--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_fx_rate_positive" CHECK ("settlements"."fx_rate" is null or "settlements"."fx_rate" > 0);--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_fx_complete" CHECK (("settlements"."original_currency" is null) = ("settlements"."fx_rate" is null));