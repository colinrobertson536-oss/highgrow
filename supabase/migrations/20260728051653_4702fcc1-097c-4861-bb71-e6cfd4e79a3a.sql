CREATE TABLE public.send_guard (
  org_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  daily_cap INTEGER NOT NULL DEFAULT 25,
  weekly_cap INTEGER NOT NULL DEFAULT 100,
  cooldown_until TIMESTAMP WITH TIME ZONE,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.send_guard TO authenticated;
GRANT ALL ON public.send_guard TO service_role;

ALTER TABLE public.send_guard ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view their org send guard"
ON public.send_guard FOR SELECT TO authenticated
USING (public.is_org_member(auth.uid(), org_id));

CREATE POLICY "Admins can insert their org send guard"
ON public.send_guard FOR INSERT TO authenticated
WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "Admins can update their org send guard"
ON public.send_guard FOR UPDATE TO authenticated
USING (public.is_org_admin(auth.uid(), org_id))
WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE TRIGGER update_send_guard_updated_at
BEFORE UPDATE ON public.send_guard
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();