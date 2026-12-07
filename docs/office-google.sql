-- Google Cloud metadata, approved model selections, and provider support. Apply before deploying new settings code.
-- Existing OpenAI/Anthropic credentials and frozen selections are preserved.
-- Enable OFFICE_GOOGLE_ENABLED only after worker-google-v1 is fresh and old workers have retired.
BEGIN;
ALTER TABLE "OfficeModelCredential" ADD COLUMN IF NOT EXISTS "connectionJson" JSONB;

ALTER TABLE "OfficeModelSettings" ADD COLUMN IF NOT EXISTS "model" TEXT;

ALTER TABLE "OfficeModelSettings" ADD COLUMN IF NOT EXISTS "modelChoicesJson" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "OfficeModelCredential" DROP CONSTRAINT IF EXISTS "OfficeModelCredential_provider_check";

ALTER TABLE "OfficeModelCredential" ADD CONSTRAINT "OfficeModelCredential_provider_check" CHECK ("provider" IN ('openai','anthropic','google'));

ALTER TABLE "OfficeModelSettings" DROP CONSTRAINT IF EXISTS "OfficeModelSettings_provider_check";

ALTER TABLE "OfficeModelSettings" ADD CONSTRAINT "OfficeModelSettings_provider_check" CHECK ("provider" IN ('openai','anthropic','google'));
COMMIT;
