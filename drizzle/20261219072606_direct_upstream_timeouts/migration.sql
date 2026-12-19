ALTER TABLE "upstream_models" ADD COLUMN "connect_timeout_ms" integer;--> statement-breakpoint
ALTER TABLE "upstream_models" ADD COLUMN "first_token_timeout_ms" integer;--> statement-breakpoint
ALTER TABLE "upstream_models" ADD COLUMN "total_timeout_ms" integer;