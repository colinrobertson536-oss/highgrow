-- Extend social_collaborators with multi-platform + relationship fields
ALTER TABLE public.social_collaborators
  ADD COLUMN IF NOT EXISTS twitter TEXT,
  ADD COLUMN IF NOT EXISTS discord TEXT,
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS follow_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS tiktok_account TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS campaigns TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS last_interaction_at TIMESTAMPTZ;

-- Interaction / communication history per creator
CREATE TABLE public.creator_interactions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL,
  collaborator_id UUID NOT NULL REFERENCES public.social_collaborators(id) ON DELETE CASCADE,
  created_by UUID,
  kind TEXT NOT NULL DEFAULT 'note',
  channel TEXT,
  body TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.creator_interactions TO authenticated;
GRANT ALL ON public.creator_interactions TO service_role;
ALTER TABLE public.creator_interactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org interactions" ON public.creator_interactions FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members insert org interactions" ON public.creator_interactions FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org interactions" ON public.creator_interactions FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members delete org interactions" ON public.creator_interactions FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE TRIGGER update_creator_interactions_updated_at BEFORE UPDATE ON public.creator_interactions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_creator_interactions_collaborator ON public.creator_interactions(collaborator_id);
CREATE INDEX IF NOT EXISTS idx_social_collaborators_org ON public.social_collaborators(org_id);