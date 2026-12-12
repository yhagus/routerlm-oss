ALTER TABLE "model_groups" DROP CONSTRAINT "model_groups_slug_key";--> statement-breakpoint
ALTER TABLE "models" DROP CONSTRAINT "models_name_key";--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "integrations" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "model_groups" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "models" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "user_id" uuid;--> statement-breakpoint
-- Existing Models, Model Groups, API Keys and Integrations move into the
-- earliest Maintainer's workspace (ADR 0125), whoever created them: their
-- Model references only stay within one workspace if they all move together.
UPDATE "models" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
);--> statement-breakpoint
UPDATE "model_groups" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
);--> statement-breakpoint
UPDATE "api_keys" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
);--> statement-breakpoint
UPDATE "integrations" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
);--> statement-breakpoint
-- A Route belongs to the owner of its Model.
UPDATE "routes" SET "user_id" = "models"."user_id" FROM "models" WHERE "models"."id" = "routes"."model_id";--> statement-breakpoint
ALTER TABLE "api_keys" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "integrations" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_groups" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "models" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "routes" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_groups" ADD CONSTRAINT "model_groups_user_id_slug_unique" UNIQUE("user_id","slug");--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_user_id_name_unique" UNIQUE("user_id","name");--> statement-breakpoint
CREATE INDEX "api_keys_user_id_idx" ON "api_keys" ("user_id");--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "model_groups" ADD CONSTRAINT "model_groups_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
