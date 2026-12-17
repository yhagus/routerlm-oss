CREATE TABLE "chatgpt_hosts" (
	"runtime" text PRIMARY KEY,
	"host_id" uuid DEFAULT gen_random_uuid() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_accounts" ADD COLUMN "oauth_registration" jsonb;
--> statement-breakpoint
UPDATE provider_accounts a SET
  is_enabled = false, disabled_reason = 'Sign in again with ChatGPT to register RouterLM',
  warm_up = NULL, warm_up_state = '{}', warm_up_reset_at = NULL,
  quota_checked_at = NULL, quota_error = NULL
FROM providers p WHERE p.id = a.provider_id AND p.oauth_login->>'flow' = 'openai-codex'
  AND a.credential_kind = 'oauth-login';
--> statement-breakpoint
DELETE FROM quota_meters q USING provider_accounts a, providers p
WHERE q.provider_account_id = a.id AND a.provider_id = p.id AND p.quota_reader = 'openai-codex';
--> statement-breakpoint
DELETE FROM usage_resets r USING provider_accounts a, providers p
WHERE r.provider_account_id = a.id AND a.provider_id = p.id AND p.quota_reader = 'openai-codex';
--> statement-breakpoint
UPDATE providers SET quota_reader = NULL WHERE quota_reader = 'openai-codex';
--> statement-breakpoint
UPDATE providers SET
  oauth_login = oauth_login - 'clientId' - 'cliVersion',
  endpoints = (SELECT jsonb_agg(CASE WHEN e->>'kind' = 'chat' AND rtrim(e->>'baseUrl','/') = 'https://chatgpt.com/backend-api/codex'
    THEN e || '{"protocol":"openai-responses","baseUrl":"https://api.openai.com/v1"}'::jsonb
    ELSE e END ORDER BY ord)
    FROM jsonb_array_elements(endpoints) WITH ORDINALITY AS items(e, ord))
WHERE oauth_login->>'flow' = 'openai-codex';
