
CREATE OR REPLACE FUNCTION public.asset_months_elapsed(p_from date, p_to date)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT GREATEST(0, (date_part('year', age(date_trunc('month', p_to::timestamp), date_trunc('month', p_from::timestamp))) * 12
         + date_part('month', age(date_trunc('month', p_to::timestamp), date_trunc('month', p_from::timestamp))))::int);
$$;
REVOKE ALL ON FUNCTION public.asset_months_elapsed(date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.asset_months_elapsed(date, date) TO authenticated;
