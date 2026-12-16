
CREATE POLICY "Owner reads own product photos" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'product-photos' AND (storage.foldername(name))[1] = public.current_business_id()::text);
CREATE POLICY "Owner uploads own product photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-photos' AND (storage.foldername(name))[1] = public.current_business_id()::text);
CREATE POLICY "Owner updates own product photos" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'product-photos' AND (storage.foldername(name))[1] = public.current_business_id()::text);
CREATE POLICY "Owner deletes own product photos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'product-photos' AND (storage.foldername(name))[1] = public.current_business_id()::text);
