-- Sending identities (rotating from-addresses on dedicated cold-email domains)
CREATE TABLE public.sending_identities (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by UUID,
  provider TEXT NOT NULL DEFAULT 'mailgun',
  domain TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT 'Just a Pinch',
  reply_to TEXT,
  daily_cap INTEGER NOT NULL DEFAULT 150,
  warmup_started_on DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (org_id, from_email)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sending_identities TO authenticated;
GRANT ALL ON public.sending_identities TO service_role;
ALTER TABLE public.sending_identities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members read sending identities" ON public.sending_identities
  FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "members insert sending identities" ON public.sending_identities
  FOR INSERT TO authenticated WITH CHECK (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "members update sending identities" ON public.sending_identities
  FOR UPDATE TO authenticated USING (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "members delete sending identities" ON public.sending_identities
  FOR DELETE TO authenticated USING (public.is_org_member(auth.uid(), org_id));

CREATE TRIGGER update_sending_identities_updated_at
  BEFORE UPDATE ON public.sending_identities
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Permanent do-not-contact list
CREATE TABLE public.email_suppressions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'manual',
  detail TEXT,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  unsubscribe_token TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (org_id, email)
);

CREATE INDEX email_suppressions_email_idx ON public.email_suppressions (email);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_suppressions TO authenticated;
GRANT ALL ON public.email_suppressions TO service_role;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members read suppressions" ON public.email_suppressions
  FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "members insert suppressions" ON public.email_suppressions
  FOR INSERT TO authenticated WITH CHECK (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "members delete suppressions" ON public.email_suppressions
  FOR DELETE TO authenticated USING (public.is_org_member(auth.uid(), org_id));

-- Per-message delivery events from the sending provider
CREATE TABLE public.email_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  identity_id UUID REFERENCES public.sending_identities(id) ON DELETE SET NULL,
  provider_message_id TEXT,
  recipient TEXT NOT NULL,
  event TEXT NOT NULL,
  detail TEXT,
  occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX email_events_org_time_idx ON public.email_events (org_id, occurred_at DESC);
CREATE INDEX email_events_msg_idx ON public.email_events (provider_message_id);

GRANT SELECT ON public.email_events TO authenticated;
GRANT ALL ON public.email_events TO service_role;
ALTER TABLE public.email_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members read email events" ON public.email_events
  FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id));
