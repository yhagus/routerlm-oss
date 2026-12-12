UPDATE "usage_logs" SET "user_id" = "api_keys"."user_id"
FROM "api_keys"
WHERE "usage_logs"."user_id" IS NULL AND "api_keys"."id" = "usage_logs"."api_key_id";--> statement-breakpoint
UPDATE "usage_logs" SET "user_id" = (
  SELECT "id" FROM "users" WHERE "role" = 'maintainer' ORDER BY "created_at", "id" LIMIT 1
) WHERE "user_id" IS NULL;--> statement-breakpoint
CREATE INDEX "usage_logs_user_id_created_at_idx" ON "usage_logs" ("user_id","created_at");
