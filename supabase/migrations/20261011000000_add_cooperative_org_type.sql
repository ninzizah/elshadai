ALTER TYPE public.org_type ADD VALUE IF NOT EXISTS 'cooperative';
ALTER TYPE public.business_type ADD VALUE IF NOT EXISTS 'cooperative';

CREATE OR REPLACE FUNCTION public.tg_org_type_consistency()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.org_type = 'school' THEN
    NEW.business_types := ARRAY['school']::business_type[];
  ELSIF NEW.org_type = 'construction' THEN
    NEW.business_types := ARRAY['construction']::business_type[];
  ELSIF NEW.org_type = 'church' THEN
    NEW.business_types := ARRAY['church']::business_type[];
  ELSIF NEW.org_type = 'cooperative' THEN
    NEW.business_types := ARRAY['cooperative']::business_type[];
  ELSE
    NEW.business_types := COALESCE(
      (SELECT array_agg(t) FROM unnest(NEW.business_types) t
       WHERE t NOT IN ('school','construction','church','cooperative')),
      ARRAY['retail_shop']::business_type[]);
  END IF;
  RETURN NEW;
END $$;
