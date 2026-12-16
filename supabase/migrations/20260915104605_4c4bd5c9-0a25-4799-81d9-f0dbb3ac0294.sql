CREATE POLICY "Business reads its construction evidence" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'construction-evidence'
     AND (storage.foldername(name))[1] = public.current_business_id()::text);
CREATE POLICY "Business uploads construction evidence" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'construction-evidence'
     AND (storage.foldername(name))[1] = public.current_business_id()::text);
CREATE POLICY "Business removes construction evidence" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'construction-evidence'
     AND (storage.foldername(name))[1] = public.current_business_id()::text
     AND public.is_manager());