-- 1. New pipeline stage enum values (added first; not used elsewhere in this migration)
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'ready_to_contact';
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'replied';
ALTER TYPE public.lead_status ADD VALUE IF NOT EXISTS 'archived';

-- 2. Notes: pinning support
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false;

-- 3. Tasks: reminder time
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS reminder_at timestamptz;

-- 4. Attachments table
CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  created_by uuid,
  file_name text NOT NULL,
  file_type text,
  file_size bigint,
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.attachments TO authenticated;
GRANT ALL ON public.attachments TO service_role;

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view org attachments"
  ON public.attachments FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), org_id));

CREATE POLICY "Members can add org attachments"
  ON public.attachments FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(auth.uid(), org_id));

CREATE POLICY "Members can delete org attachments"
  ON public.attachments FOR DELETE TO authenticated
  USING (public.is_org_member(auth.uid(), org_id));

CREATE INDEX IF NOT EXISTS idx_attachments_lead ON public.attachments(lead_id);

-- 5. Performance indexes for leads at scale
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_leads_org_status ON public.leads(org_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_org_updated ON public.leads(org_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_next_follow_up ON public.leads(next_follow_up) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_tags_gin ON public.leads USING gin(tags);
CREATE INDEX IF NOT EXISTS idx_leads_name_trgm ON public.leads USING gin(business_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_leads_city_trgm ON public.leads USING gin(city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON public.leads(phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_website ON public.leads(website) WHERE website IS NOT NULL;

-- 6. Notes / tasks search + lookup indexes
CREATE INDEX IF NOT EXISTS idx_notes_lead ON public.notes(lead_id);
CREATE INDEX IF NOT EXISTS idx_notes_body_trgm ON public.notes USING gin(body gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_tasks_lead ON public.tasks(lead_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON public.tasks(status, due_date);
CREATE INDEX IF NOT EXISTS idx_activity_lead_created ON public.activity_logs(lead_id, created_at DESC);