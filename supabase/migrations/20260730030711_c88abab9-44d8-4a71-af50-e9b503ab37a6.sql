DO $$
DECLARE
  ids uuid[];
BEGIN
  SELECT array_agg(id) INTO ids
  FROM public.leads
  WHERE business_name ILIKE '%potomac holistic%'
     OR business_name ILIKE 'md tobacco shop%'
     OR business_name ILIKE 'vape loft md%';

  IF ids IS NULL THEN RETURN; END IF;

  INSERT INTO public.email_suppressions (org_id, email, reason, detail, lead_id)
  SELECT org_id, lower(email), 'manual', 'Blocked store — never contact', id
  FROM public.leads WHERE id = ANY(ids) AND email IS NOT NULL AND email <> '';

  DELETE FROM public.activity_logs WHERE lead_id = ANY(ids);
  DELETE FROM public.notes WHERE lead_id = ANY(ids);
  DELETE FROM public.tasks WHERE lead_id = ANY(ids);
  DELETE FROM public.contacts WHERE lead_id = ANY(ids);
  DELETE FROM public.attachments WHERE lead_id = ANY(ids);
  UPDATE public.email_events SET lead_id = NULL WHERE lead_id = ANY(ids);
  UPDATE public.email_suppressions SET lead_id = NULL WHERE lead_id = ANY(ids);
  DELETE FROM public.leads WHERE id = ANY(ids);
END $$;