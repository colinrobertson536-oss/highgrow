-- Desktop app settings: the user's own API keys and provider choices.
-- Secret values are AES-256-GCM encrypted with the per-install secret
-- (src/server/connectionKeyCrypto.server.ts) before they are stored.
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  is_secret boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
