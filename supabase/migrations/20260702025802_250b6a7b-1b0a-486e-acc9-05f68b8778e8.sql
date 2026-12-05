CREATE POLICY "Members read lead attachments"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'lead-attachments'
    AND public.is_org_member(auth.uid(), ((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY "Members upload lead attachments"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lead-attachments'
    AND public.is_org_member(auth.uid(), ((storage.foldername(name))[1])::uuid)
  );

CREATE POLICY "Members delete lead attachments"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'lead-attachments'
    AND public.is_org_member(auth.uid(), ((storage.foldername(name))[1])::uuid)
  );