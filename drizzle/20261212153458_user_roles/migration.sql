ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'tenant' NOT NULL;--> statement-breakpoint
-- The earliest existing User becomes the Maintainer (ADR 0125); every other
-- existing User keeps the column default, Tenant.
UPDATE "users" SET "role" = 'maintainer'
WHERE "id" = (SELECT "id" FROM "users" ORDER BY "created_at", "id" LIMIT 1);
