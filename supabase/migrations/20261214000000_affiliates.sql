-- Affiliate sellers: people invited to sell on commission, with their terms.
CREATE TABLE public.affiliates (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id uuid NOT NULL,
  created_by uuid,
  name text NOT NULL,
  platform text,
  handle text,
  profile_url text NOT NULL,
  email text,
  followers integer,
  description text,
  link_check text NOT NULL DEFAULT 'unknown' CHECK (link_check IN ('found', 'unknown')),
  link_checked_at timestamptz,
  status text NOT NULL DEFAULT 'prospect'
    CHECK (status IN ('prospect', 'invited', 'joined', 'declined')),
  discount_code text,
  commission_rate numeric(5, 2) CHECK (commission_rate > 0 AND commission_rate <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX affiliates_org_profile ON public.affiliates (org_id, lower(profile_url));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.affiliates TO authenticated;
GRANT ALL ON public.affiliates TO service_role;
ALTER TABLE public.affiliates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org affiliates" ON public.affiliates FOR SELECT USING (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members insert org affiliates" ON public.affiliates FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org affiliates" ON public.affiliates FOR UPDATE USING (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members delete org affiliates" ON public.affiliates FOR DELETE USING (is_org_member(auth.uid(), org_id));
CREATE TRIGGER update_affiliates_updated_at BEFORE UPDATE ON public.affiliates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
