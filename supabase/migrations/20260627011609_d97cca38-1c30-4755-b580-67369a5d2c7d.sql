-- ============ ENUMS ============
CREATE TYPE public.app_role AS ENUM ('admin', 'member');
CREATE TYPE public.org_role AS ENUM ('owner', 'admin', 'member');
CREATE TYPE public.business_type AS ENUM ('dispensary','smoke_shop','cultivator','processor','manufacturer','distributor','other');
CREATE TYPE public.lead_status AS ENUM ('new_lead','researching','contacted','waiting','interested','meeting_scheduled','sample_sent','negotiating','customer','closed_lost');
CREATE TYPE public.lead_priority AS ENUM ('low','medium','high');

-- ============ UPDATED_AT HELPER ============
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- ============ ORGANIZATIONS ============
CREATE TABLE public.organizations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT,
  industry public.business_type NOT NULL DEFAULT 'dispensary',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organizations TO authenticated;
GRANT ALL ON public.organizations TO service_role;

-- ============ PROFILES ============
CREATE TABLE public.profiles (
  id UUID NOT NULL PRIMARY KEY,
  full_name TEXT,
  avatar_url TEXT,
  email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- ============ ORGANIZATION MEMBERS ============
CREATE TABLE public.organization_members (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role public.org_role NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_members TO authenticated;
GRANT ALL ON public.organization_members TO service_role;

-- ============ PLATFORM ROLES (admin) ============
CREATE TABLE public.user_roles (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

-- ============ LEADS ============
CREATE TABLE public.leads (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  created_by UUID,
  business_name TEXT NOT NULL,
  business_type public.business_type NOT NULL DEFAULT 'dispensary',
  owner_name TEXT,
  buyer_name TEXT,
  manager_name TEXT,
  email TEXT,
  phone TEXT,
  website TEXT,
  instagram TEXT,
  facebook TEXT,
  linkedin TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  zip TEXT,
  license_number TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  priority public.lead_priority NOT NULL DEFAULT 'medium',
  status public.lead_status NOT NULL DEFAULT 'new_lead',
  estimated_revenue NUMERIC NOT NULL DEFAULT 0,
  products_sold TEXT,
  notes TEXT,
  logo_url TEXT,
  custom_fields JSONB NOT NULL DEFAULT '{}',
  last_contact_at TIMESTAMPTZ,
  next_follow_up TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leads TO authenticated;
GRANT ALL ON public.leads TO service_role;
CREATE INDEX idx_leads_org ON public.leads(org_id);
CREATE INDEX idx_leads_status ON public.leads(org_id, status);

-- ============ SECURITY DEFINER HELPERS ============
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(_user_id UUID, _org_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = _user_id AND org_id = _org_id);
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(_user_id UUID, _org_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = _user_id AND org_id = _org_id AND role IN ('owner','admin'));
$$;

-- ============ RLS ============
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

-- organizations
CREATE POLICY "Members can view their orgs" ON public.organizations FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Org admins can update" ON public.organizations FOR UPDATE TO authenticated
  USING (public.is_org_admin(auth.uid(), id) OR public.has_role(auth.uid(), 'admin'));

-- profiles
CREATE POLICY "Users view own profile" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid());

-- organization_members
CREATE POLICY "View memberships in own orgs" ON public.organization_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_member(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Org admins manage members" ON public.organization_members FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.is_org_admin(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'));

-- user_roles
CREATE POLICY "Users view own roles" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- leads
CREATE POLICY "Members view org leads" ON public.leads FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Members insert org leads" ON public.leads FOR INSERT TO authenticated
  WITH CHECK (public.is_org_member(auth.uid(), org_id));
CREATE POLICY "Members update org leads" ON public.leads FOR UPDATE TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Members delete org leads" ON public.leads FOR DELETE TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.has_role(auth.uid(), 'admin'));

-- ============ UPDATED_AT TRIGGERS ============
CREATE TRIGGER trg_orgs_updated BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_leads_updated BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============ DEMO SEED FUNCTION ============
CREATE OR REPLACE FUNCTION public.seed_demo_leads(_org_id UUID, _user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.leads (org_id, created_by, business_name, business_type, owner_name, buyer_name, email, phone, city, state, license_number, tags, priority, status, estimated_revenue, products_sold, next_follow_up, last_contact_at) VALUES
  (_org_id,_user_id,'Green Leaf Collective','dispensary','Marcus Webb','Dana Cole','buyer@greenleaf.co','503-555-0142','Portland','OR','C11-0000123','{flower,premium}','high','interested',120000,'Flower, Pre-rolls', now()+interval '2 days', now()-interval '3 days'),
  (_org_id,_user_id,'Silver State Wellness','dispensary','Priya Anand','Tom Reyes','hello@silverstate.com','702-555-0199','Las Vegas','NV','RD-0099','{vape,reorder}','medium','contacted',55000,'Vapes, Edibles', now()+interval '1 day', now()-interval '1 day'),
  (_org_id,_user_id,'Highland Provisions','smoke_shop','Greg Halvorsen',NULL,'orders@highland.shop','303-555-0110','Denver','CO','SMK-2231','{glass,accessories}','low','researching',18500,'Glass, Accessories', now()+interval '5 days', NULL),
  (_org_id,_user_id,'The Hemp Emporium','smoke_shop','Lila Cruz','Ben Ford','lila@hempemporium.com','512-555-0167','Austin','TX','HMP-4410','{cbd,hot-lead}','high','meeting_scheduled',95000,'CBD, Hemp flower', now()+interval '3 days', now()-interval '2 days'),
  (_org_id,_user_id,'Terrapin Care Station','dispensary','Owen Diaz',NULL,'info@terrapincare.com','410-555-0188','Baltimore','MD','MD-7782','{medical}','medium','negotiating',60000,'Tinctures, Topicals', now()+interval '4 days', now()-interval '5 days'),
  (_org_id,_user_id,'Northern Lights Supply','distributor','Sara Kim','Alex Yu','sara@nlsupply.com','206-555-0123','Seattle','WA','DIST-1190','{wholesale,bulk}','high','customer',200000,'Bulk flower, Concentrates', now()+interval '14 days', now()-interval '7 days'),
  (_org_id,_user_id,'Emerald City Dispensary','dispensary','Nina Park',NULL,'nina@emeraldcity.com','206-555-0144','Seattle','WA','RD-3321','{premium}','medium','new_lead',15000,'Flower', now()+interval '6 days', NULL),
  (_org_id,_user_id,'Cascade Cultivators','cultivator','Drew Bishop','Mara Sole','grow@cascade.farm','541-555-0177','Eugene','OR','LIC-CULT-22','{grower,supply}','low','waiting',42000,'Live resin, Flower', now()+interval '8 days', now()-interval '10 days'),
  (_org_id,_user_id,'Pacific Cannabis Co.','distributor','Hank Moss','Joy Lin','hank@pacificco.com','619-555-0150','San Diego','CA','DIST-5540','{key-account}','high','sample_sent',190000,'Full catalog', now()+interval '2 days', now()-interval '1 day'),
  (_org_id,_user_id,'Roots & Remedies','processor','Eva Stone',NULL,'eva@rootsremedies.com','510-555-0162','Oakland','CA','PROC-8811','{extracts}','medium','contacted',85000,'Extracts, Carts', now()+interval '3 days', now()-interval '4 days'),
  (_org_id,_user_id,'Bud & Bloom','dispensary','Cy Ngata','Rae Voss','orders@budbloom.com','213-555-0133','Los Angeles','CA','RD-9001','{customer,vip}','high','customer',65000,'Flower, Edibles', now()+interval '21 days', now()-interval '12 days'),
  (_org_id,_user_id,'Summit Distribution','distributor','Will Ash',NULL,'will@summitdist.com','720-555-0171','Boulder','CO','DIST-3300','{cold}','low','closed_lost',0,'—', NULL, now()-interval '30 days');
END;
$$;

-- ============ NEW USER ONBOARDING ============
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();