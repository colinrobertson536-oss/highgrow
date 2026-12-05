CREATE POLICY "Members delete org activity" ON public.activity_logs
FOR DELETE
USING (public.is_org_member(auth.uid(), org_id));