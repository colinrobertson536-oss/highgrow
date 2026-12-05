
CREATE TABLE public.social_collaborators (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL,
  created_by UUID,
  name TEXT NOT NULL,
  tiktok_handle TEXT,
  tiktok_url TEXT,
  instagram TEXT,
  youtube TEXT,
  other_social TEXT,
  email TEXT,
  notes TEXT,
  content_count INTEGER NOT NULL DEFAULT 0,
  interactions INTEGER NOT NULL DEFAULT 0,
  follower_count INTEGER NOT NULL DEFAULT 0,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.social_collaborators TO authenticated;
GRANT ALL ON public.social_collaborators TO service_role;
ALTER TABLE public.social_collaborators ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org collaborators" ON public.social_collaborators FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members insert org collaborators" ON public.social_collaborators FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org collaborators" ON public.social_collaborators FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members delete org collaborators" ON public.social_collaborators FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE TRIGGER update_social_collaborators_updated_at BEFORE UPDATE ON public.social_collaborators FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.discovered_creators (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL,
  created_by UUID,
  name TEXT NOT NULL,
  handle TEXT,
  platform TEXT,
  profile_url TEXT,
  email TEXT,
  socials JSONB NOT NULL DEFAULT '{}'::jsonb,
  followers TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.discovered_creators TO authenticated;
GRANT ALL ON public.discovered_creators TO service_role;
ALTER TABLE public.discovered_creators ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org discovered" ON public.discovered_creators FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members insert org discovered" ON public.discovered_creators FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org discovered" ON public.discovered_creators FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Members delete org discovered" ON public.discovered_creators FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(), 'admin'::app_role));
CREATE TRIGGER update_discovered_creators_updated_at BEFORE UPDATE ON public.discovered_creators FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
