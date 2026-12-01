-- Bitdeer AI, Experiential Labs, Fireworks AI, OpenRouter and OrcaRouter were
-- checked on 2026-11-28, so their catalog files no longer opt out of Verified.
-- The seeder never changes existing Providers, so an install marks them Verified
-- here, once, on the day their catalog file was checked. A Provider already
-- Verified keeps its date, and one an operator created stays as it is.
UPDATE "providers"
SET "verified" = true, "verified_at" = '2026-11-28T00:00:00Z'
WHERE "is_from_catalog" = true
  AND "verified" = false
  AND "slug" IN ('bitdeer-ai', 'experiential-labs', 'fireworks-ai', 'openrouter', 'orcarouter');
