ALTER TABLE "upstream_models" DROP CONSTRAINT "upstream_models_provider_id_upstream_model_id_unique";--> statement-breakpoint
ALTER TABLE "providers" DROP CONSTRAINT "providers_slug_key";--> statement-breakpoint
ALTER TABLE "provider_accounts" ADD COLUMN "user_id" uuid;--> statement-breakpoint
-- Existing Provider Accounts move into the earliest Maintainer's workspace
-- (ADR 0125) before the column becomes required.
UPDATE "provider_accounts" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
);--> statement-breakpoint
ALTER TABLE "provider_accounts" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "providers" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "upstream_models" ADD COLUMN "user_id" uuid;--> statement-breakpoint
CREATE INDEX "provider_accounts_user_id_idx" ON "provider_accounts" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "providers_global_slug_unique" ON "providers" ("slug") WHERE "user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "providers_user_id_slug_unique" ON "providers" ("user_id","slug") WHERE "user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "upstream_models_global_provider_id_upstream_model_id_unique" ON "upstream_models" ("provider_id","upstream_model_id") WHERE "user_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "upstream_models_user_id_provider_id_upstream_model_id_unique" ON "upstream_models" ("provider_id","upstream_model_id","user_id") WHERE "user_id" is not null;--> statement-breakpoint
ALTER TABLE "provider_accounts" ADD CONSTRAINT "provider_accounts_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "providers" ADD CONSTRAINT "providers_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "upstream_models" ADD CONSTRAINT "upstream_models_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;