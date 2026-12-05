CREATE TABLE "api_key_allowances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"api_key_id" uuid NOT NULL,
	"label" text,
	"model_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"model_group_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"spend_limit" numeric(18,10),
	"spent" numeric(18,10) DEFAULT '0' NOT NULL,
	"request_rate" integer,
	"concurrency_limit" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "api_key_allowances_api_key_id_idx" ON "api_key_allowances" ("api_key_id");--> statement-breakpoint
ALTER TABLE "api_key_allowances" ADD CONSTRAINT "api_key_allowances_api_key_id_api_keys_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "api_keys"("id") ON DELETE CASCADE;