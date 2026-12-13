ALTER TABLE "models" ADD COLUMN "persona_enabled" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
UPDATE "models" SET "persona_enabled" = false WHERE "kind" <> 'chat';
