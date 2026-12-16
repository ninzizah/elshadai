-- Staff cannot read the businesses row; this only returns the caller's own organisation type.
CREATE OR REPLACE FUNCTION public.current_org_type() RETURNS org_type LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT org_type FROM businesses WHERE id = public.current_business_id()
$$;
REVOKE EXECUTE ON FUNCTION public.current_org_type() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.current_org_type() TO authenticated;