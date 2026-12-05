ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS google_place_id text,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS rating numeric,
  ADD COLUMN IF NOT EXISTS review_count integer,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

-- Prevent re-importing the same Google place into a workspace.
CREATE UNIQUE INDEX IF NOT EXISTS leads_org_place_uidx
  ON public.leads (org_id, google_place_id)
  WHERE google_place_id IS NOT NULL;

-- Speed up common list ordering / filtering.
CREATE INDEX IF NOT EXISTS leads_org_updated_idx
  ON public.leads (org_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS leads_status_idx
  ON public.leads (org_id, status);