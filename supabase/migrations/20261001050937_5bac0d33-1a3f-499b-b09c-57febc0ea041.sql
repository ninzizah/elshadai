CREATE TYPE public.org_type AS ENUM ('business', 'school', 'construction');
ALTER TABLE public.businesses ADD COLUMN org_type public.org_type NOT NULL DEFAULT 'business';

UPDATE public.businesses SET org_type = 'school'
  WHERE business_types = ARRAY['school']::public.business_type[];
UPDATE public.businesses SET org_type = 'construction'
  WHERE business_types = ARRAY['construction']::public.business_type[];

-- Keep the operational types in line with the organisation type.
CREATE OR REPLACE FUNCTION public.tg_org_type_consistency()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.org_type = 'school' THEN
    NEW.business_types := ARRAY['school']::business_type[];
  ELSIF NEW.org_type = 'construction' THEN
    NEW.business_types := ARRAY['construction']::business_type[];
  ELSE
    NEW.business_types := COALESCE(
      (SELECT array_agg(t) FROM unnest(NEW.business_types) t WHERE t NOT IN ('school','construction')),
      ARRAY['retail_shop']::business_type[]);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER businesses_org_type_consistency BEFORE INSERT OR UPDATE OF org_type, business_types
  ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.tg_org_type_consistency();

CREATE OR REPLACE FUNCTION public.current_org_type()
RETURNS public.org_type LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT org_type FROM businesses WHERE id = public.current_business_id()
$$;
REVOKE EXECUTE ON FUNCTION public.current_org_type() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.current_org_type() TO authenticated;