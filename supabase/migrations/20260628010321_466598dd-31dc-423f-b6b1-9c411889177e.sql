-- ===== Enums =====
DO $$ BEGIN
  CREATE TYPE public.task_type AS ENUM ('call','email','meeting','visit_store','send_sample','check_in','other');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.task_status AS ENUM ('open','completed','cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.subscription_tier AS ENUM ('free','pro','business','enterprise');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ===== Organizations: subscription + usage =====
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS subscription_tier public.subscription_tier NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS usage_limits jsonb NOT NULL DEFAULT '{"max_leads":100,"max_members":2,"max_templates":5}'::jsonb;

-- ===== Leads: demo flag =====
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

-- ===== Contacts =====
CREATE TABLE IF NOT EXISTS public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  created_by uuid,
  name text NOT NULL,
  role text,
  email text,
  phone text,
  is_primary boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contacts TO authenticated;
GRANT ALL ON public.contacts TO service_role;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org contacts" ON public.contacts FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members insert org contacts" ON public.contacts FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org contacts" ON public.contacts FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members delete org contacts" ON public.contacts FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));

-- ===== Notes =====
CREATE TABLE IF NOT EXISTS public.notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  created_by uuid,
  body text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes TO authenticated;
GRANT ALL ON public.notes TO service_role;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org notes" ON public.notes FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members insert org notes" ON public.notes FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org notes" ON public.notes FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members delete org notes" ON public.notes FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));

-- ===== Tasks =====
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  created_by uuid,
  title text NOT NULL,
  task_type public.task_type NOT NULL DEFAULT 'call',
  status public.task_status NOT NULL DEFAULT 'open',
  priority public.lead_priority NOT NULL DEFAULT 'medium',
  due_date timestamptz,
  notes text,
  completed_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org tasks" ON public.tasks FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members insert org tasks" ON public.tasks FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org tasks" ON public.tasks FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members delete org tasks" ON public.tasks FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));

-- ===== Email templates =====
CREATE TABLE IF NOT EXISTS public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by uuid,
  name text NOT NULL,
  subject text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_templates TO authenticated;
GRANT ALL ON public.email_templates TO service_role;
ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org templates" ON public.email_templates FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members insert org templates" ON public.email_templates FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org templates" ON public.email_templates FOR UPDATE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members delete org templates" ON public.email_templates FOR DELETE USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));

-- ===== Activity logs =====
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES public.leads(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  detail text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.activity_logs TO authenticated;
GRANT ALL ON public.activity_logs TO service_role;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org activity" ON public.activity_logs FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Members insert org activity" ON public.activity_logs FOR INSERT WITH CHECK (is_org_member(auth.uid(), org_id));

-- ===== Pipeline stages (configurable per org) =====
CREATE TABLE IF NOT EXISTS public.pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pipeline_stages TO authenticated;
GRANT ALL ON public.pipeline_stages TO service_role;
ALTER TABLE public.pipeline_stages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members view org stages" ON public.pipeline_stages FOR SELECT USING (is_org_member(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));
CREATE POLICY "Admins manage org stages" ON public.pipeline_stages FOR ALL USING (is_org_admin(auth.uid(), org_id) OR has_role(auth.uid(),'admin')) WITH CHECK (is_org_admin(auth.uid(), org_id) OR has_role(auth.uid(),'admin'));

-- ===== updated_at triggers =====
CREATE TRIGGER trg_contacts_updated BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_notes_updated BEFORE UPDATE ON public.notes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_tasks_updated BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_templates_updated BEFORE UPDATE ON public.email_templates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== Indexes =====
CREATE INDEX IF NOT EXISTS idx_notes_lead ON public.notes(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_org ON public.tasks(org_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_lead ON public.tasks(lead_id);
CREATE INDEX IF NOT EXISTS idx_activity_lead ON public.activity_logs(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_org ON public.activity_logs(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contacts_lead ON public.contacts(lead_id);

-- ===== Seed default pipeline stages + templates for existing orgs =====
INSERT INTO public.pipeline_stages (org_id, key, label, position)
SELECT o.id, s.key, s.label, s.position
FROM public.organizations o
CROSS JOIN (VALUES
  ('new_lead','New Lead',0),
  ('researching','Researching',1),
  ('contacted','Contacted',2),
  ('waiting','Waiting',3),
  ('interested','Interested',4),
  ('meeting_scheduled','Meeting Scheduled',5),
  ('sample_sent','Sample Sent',6),
  ('negotiating','Negotiating',7),
  ('customer','Customer',8),
  ('closed_lost','Closed Lost',9)
) AS s(key,label,position)
ON CONFLICT (org_id, key) DO NOTHING;

-- ===== Update seed_demo_leads to mark demo data + seed templates/stages on new signups =====
CREATE OR REPLACE FUNCTION public.seed_org_defaults(_org_id uuid, _user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  INSERT INTO public.pipeline_stages (org_id, key, label, position) VALUES
    (_org_id,'new_lead','New Lead',0),(_org_id,'researching','Researching',1),
    (_org_id,'contacted','Contacted',2),(_org_id,'waiting','Waiting',3),
    (_org_id,'interested','Interested',4),(_org_id,'meeting_scheduled','Meeting Scheduled',5),
    (_org_id,'sample_sent','Sample Sent',6),(_org_id,'negotiating','Negotiating',7),
    (_org_id,'customer','Customer',8),(_org_id,'closed_lost','Closed Lost',9)
  ON CONFLICT (org_id, key) DO NOTHING;

  INSERT INTO public.email_templates (org_id, created_by, name, subject, body, is_demo) VALUES
    (_org_id,_user_id,'Intro Outreach','Partnering with {{business_name}}',
     E'Hi {{owner_name}},\n\nI came across {{business_name}} in {{city}}, {{state}} and would love to share our wholesale catalog. Are you open to a quick call this week?\n\nBest,\nYour Rep', true),
    (_org_id,_user_id,'Follow Up','Following up — {{business_name}}',
     E'Hi {{owner_name}},\n\nJust circling back on my previous note. Happy to send samples to {{business_name}} whenever works for you.\n\nThanks!', true);
END; $$;
REVOKE ALL ON FUNCTION public.seed_org_defaults(uuid,uuid) FROM PUBLIC, anon, authenticated;

-- mark demo leads + seed defaults inside handle_new_user
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  _name TEXT;
  _org_id UUID;
BEGIN
  _name := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1));
  INSERT INTO public.profiles (id, full_name, email, avatar_url)
  VALUES (NEW.id, _name, NEW.email, NEW.raw_user_meta_data->>'avatar_url');
  INSERT INTO public.organizations (name, industry)
  VALUES (COALESCE(_name,'My') || '''s Workspace', 'dispensary')
  RETURNING id INTO _org_id;
  INSERT INTO public.organization_members (org_id, user_id, role)
  VALUES (_org_id, NEW.id, 'owner');
  PERFORM public.seed_demo_leads(_org_id, NEW.id);
  PERFORM public.seed_org_defaults(_org_id, NEW.id);
  RETURN NEW;
END; $$;

-- mark existing seeded demo leads
UPDATE public.leads SET is_demo = true WHERE created_at < now();