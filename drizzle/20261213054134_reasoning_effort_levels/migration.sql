ALTER TABLE "upstream_models" ADD COLUMN "reasoning" jsonb;--> statement-breakpoint
ALTER TABLE "usage_logs" ADD COLUMN "requested_reasoning_effort" text;--> statement-breakpoint
ALTER TABLE "usage_logs" ADD COLUMN "reasoning_effort_reason" text;--> statement-breakpoint
DO $$
DECLARE
  path text[];
BEGIN
  FOREACH path SLICE 1 IN ARRAY ARRAY[
    ['defaults', 'reasoningEffort'], ['forced', 'reasoningEffort'], ['caps', 'reasoningEffort']
  ] LOOP
    UPDATE models SET parameter_policy = CASE parameter_policy #>> path
      WHEN 'none' THEN parameter_policy #- path
      ELSE jsonb_set(parameter_policy, path, '"low"')
    END WHERE parameter_policy #>> path IN ('none', 'minimal');

    UPDATE routes SET parameter_policy_override = CASE parameter_policy_override #>> path
      WHEN 'none' THEN parameter_policy_override #- path
      ELSE jsonb_set(parameter_policy_override, path, '"low"')
    END WHERE parameter_policy_override #>> path IN ('none', 'minimal');
  END LOOP;
END $$;
--> statement-breakpoint
UPDATE providers
SET quirks = jsonb_set(
  quirks, '{reasoningAsThinking,efforts}',
  (quirks #> '{reasoningAsThinking,efforts}') - 'none' - 'minimal' ||
  jsonb_build_object('max', coalesce(quirks #>> '{reasoningAsThinking,efforts,max}', quirks #>> '{reasoningAsThinking,efforts,xhigh}'))
)
WHERE quirks #>> '{reasoningAsThinking,efforts,xhigh}' IS NOT NULL;
