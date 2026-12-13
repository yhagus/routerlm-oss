CREATE TABLE "model_personas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"model_id" uuid NOT NULL,
	"name" text NOT NULL,
	"instructions" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "model_personas_model_name_unique" ON "model_personas" ("model_id",lower("name"));--> statement-breakpoint
ALTER TABLE "model_personas" ADD CONSTRAINT "model_personas_model_id_models_id_fkey" FOREIGN KEY ("model_id") REFERENCES "models"("id") ON DELETE CASCADE;