CREATE OR REPLACE FUNCTION private.tg_lock_org_type()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.org_type IS DISTINCT FROM OLD.org_type
     AND auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'The organisation type cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER businesses_lock_org_type BEFORE UPDATE OF org_type ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION private.tg_lock_org_type();