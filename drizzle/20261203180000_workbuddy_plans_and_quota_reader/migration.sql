-- WorkBuddy sells Free and Pro, reads its monthly credit allowance from the
-- enterprise usage endpoint, and refuses a model a Free account may not call
-- with business code 11158. The seeder never changes existing Providers or
-- Upstream Models, so an install that already has WorkBuddy gets them here,
-- unless an operator already set its Plans, quota reader, not-in-plan codes or
-- Plan Coverage.
UPDATE "providers"
SET "plans" = '[{"value":"free","name":"Free"},{"value":"pro","name":"Pro"}]'::jsonb,
    "allows_no_plan" = false
WHERE "slug" = 'workbuddy' AND "is_from_catalog" = true AND "plans" = '[]'::jsonb;
--> statement-breakpoint
UPDATE "providers" SET "quota_reader" = 'workbuddy' WHERE "slug" = 'workbuddy' AND "is_from_catalog" = true AND "quota_reader" IS NULL;
--> statement-breakpoint
UPDATE "providers" SET "quirks" = "quirks" || '{"notInPlanErrorCodes":[11158]}'::jsonb WHERE "slug" = 'workbuddy' AND "is_from_catalog" = true AND NOT ("quirks" ? 'notInPlanErrorCodes');
--> statement-breakpoint
UPDATE "provider_accounts"
SET "plan_choice" = 'auto'
WHERE "provider_id" IN (
    SELECT "id" FROM "providers"
    WHERE "slug" = 'workbuddy' AND "is_from_catalog" = true AND "allows_no_plan" = false
  )
  AND "plan_choice" = 'none';
--> statement-breakpoint
UPDATE "upstream_models"
SET "plan_coverage" = ARRAY['pro']
WHERE "provider_id" IN (SELECT "id" FROM "providers" WHERE "slug" = 'workbuddy' AND "is_from_catalog" = true)
  AND "plan_coverage" IS NULL
  AND "upstream_model_id" IN (
    'gpt-6.2-astra',
    'gpt-6-astra',
    'gpt-6.2-sol',
    'gpt-6.1-sol',
    'gpt-6-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-5.6-luna',
    'grok-4.7',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'kimi-k3.1-pro',
    'kimi-k3.1-pro-highspeed'
  );
