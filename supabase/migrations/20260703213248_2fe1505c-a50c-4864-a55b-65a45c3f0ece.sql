
DO $$
DECLARE
  admin_org uuid := '79916e6b-d46f-41d1-819a-f9788aa0b6f6';
  admin_uid uuid := 'a4acb21f-b659-406a-8a45-d3a6a4ae3a51';
  demo_names text[] := ARRAY['Green Leaf Collective','Silver State Wellness','Highland Provisions','The Hemp Emporium','Terrapin Care Station','Northern Lights Supply','Emerald City Dispensary','Cascade Cultivators','Pacific Cannabis Co.','Roots & Remedies','Bud & Bloom','Summit Distribution'];
  src_orgs uuid[] := ARRAY['922d3cfe-e43d-49be-b512-80d7f4df0279','a490e13b-5bd7-429c-bbb0-b83da4439ea4']::uuid[];
BEGIN
  -- 1. Remove the auto-seeded demo leads from the admin org
  DELETE FROM public.activity_logs WHERE lead_id IN (SELECT id FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names));
  DELETE FROM public.notes WHERE lead_id IN (SELECT id FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names));
  DELETE FROM public.tasks WHERE lead_id IN (SELECT id FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names));
  DELETE FROM public.contacts WHERE lead_id IN (SELECT id FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names));
  DELETE FROM public.attachments WHERE lead_id IN (SELECT id FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names));
  DELETE FROM public.leads WHERE org_id = admin_org AND business_name = ANY(demo_names);

  -- Also clear demo email templates for the admin org so it's clean
  DELETE FROM public.email_templates WHERE org_id = admin_org AND is_demo = true;

  -- 2. Identify the real leads to migrate (exclude any demo leads in source orgs)
  CREATE TEMP TABLE _mig AS
    SELECT id FROM public.leads
    WHERE org_id = ANY(src_orgs) AND business_name <> ALL(demo_names);

  -- 3. Reassign child records first
  UPDATE public.activity_logs SET org_id = admin_org WHERE lead_id IN (SELECT id FROM _mig);
  UPDATE public.notes SET org_id = admin_org, created_by = admin_uid WHERE lead_id IN (SELECT id FROM _mig);
  UPDATE public.tasks SET org_id = admin_org, created_by = admin_uid WHERE lead_id IN (SELECT id FROM _mig);
  UPDATE public.contacts SET org_id = admin_org, created_by = admin_uid WHERE lead_id IN (SELECT id FROM _mig);
  UPDATE public.attachments SET org_id = admin_org, created_by = admin_uid WHERE lead_id IN (SELECT id FROM _mig);

  -- 4. Reassign the leads themselves
  UPDATE public.leads SET org_id = admin_org, created_by = admin_uid WHERE id IN (SELECT id FROM _mig);

  DROP TABLE _mig;
END $$;
