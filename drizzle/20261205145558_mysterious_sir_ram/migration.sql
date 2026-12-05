ALTER TABLE "usage_logs" ADD COLUMN "model_allowance_id" uuid;--> statement-breakpoint
ALTER TABLE "usage_logs" ADD COLUMN "model_allowance_label" text;--> statement-breakpoint
CREATE INDEX "usage_logs_model_allowance_id_created_at_idx" ON "usage_logs" ("model_allowance_id","created_at");