ALTER TABLE "provider_accounts" ADD COLUMN "warm_up" jsonb;--> statement-breakpoint
ALTER TABLE "provider_accounts" ADD COLUMN "warm_up_state" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_accounts" ADD COLUMN "warm_up_reset_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_logs" ADD COLUMN "is_quota_warm_up" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "usage_logs_provider_account_id_created_at_idx" ON "usage_logs" ("provider_account_id","created_at");