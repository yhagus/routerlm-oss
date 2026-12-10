-- The Google AI Plan Provider now ships its sign-in flow chosen, with the OAuth
-- client fields empty until an operator fills in the client Google approved for
-- their app. The seeder never changes existing Providers, so an install that
-- already has the Provider gets the flow here, unless an operator already chose
-- a sign-in flow or the Provider was not created from the Catalog.
UPDATE "providers"
SET "oauth_login" = '{"flow":"google-ai-plan","clientId":"","clientSecret":""}'::jsonb
WHERE "slug" = 'google-ai-plan'
  AND "is_from_catalog" = true
  AND "oauth_login" IS NULL;
