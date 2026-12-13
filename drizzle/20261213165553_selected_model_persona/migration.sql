ALTER TABLE "models" ADD COLUMN "selected_persona_id" uuid;--> statement-breakpoint
ALTER TABLE "model_personas" ADD CONSTRAINT "model_personas_owner_id_unique" UNIQUE("model_id","id");--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_selected_persona_fk" FOREIGN KEY ("id","selected_persona_id") REFERENCES "model_personas"("model_id","id");