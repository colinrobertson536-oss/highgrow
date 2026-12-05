CREATE TABLE public.email_provider_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('mailgun','resend')),
  api_key_ciphertext text NOT NULL,
  region text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, provider)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_provider_keys TO authenticated;
GRANT ALL ON public.email_provider_keys TO service_role;

ALTER TABLE public.email_provider_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view provider keys"
ON public.email_provider_keys FOR SELECT TO authenticated
USING (public.is_org_member(auth.uid(), org_id));

CREATE POLICY "Admins can add provider keys"
ON public.email_provider_keys FOR INSERT TO authenticated
WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "Admins can update provider keys"
ON public.email_provider_keys FOR UPDATE TO authenticated
USING (public.is_org_admin(auth.uid(), org_id))
WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE POLICY "Admins can delete provider keys"
ON public.email_provider_keys FOR DELETE TO authenticated
USING (public.is_org_admin(auth.uid(), org_id));

CREATE TRIGGER update_email_provider_keys_updated_at
BEFORE UPDATE ON public.email_provider_keys
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();