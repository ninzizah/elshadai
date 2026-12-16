-- Fix church record numbering: generated ids must carry the dash (P-0001) and the
-- sequence scan must recognise both dashed and undashed legacy values.
CREATE OR REPLACE FUNCTION private.church_next_num(p_biz uuid, p_table text, p_prefix text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_col text := CASE p_table
    WHEN 'church_people' THEN 'person_number'
    WHEN 'church_members' THEN 'member_number'
    WHEN 'church_baptisms' THEN 'baptism_number'
    WHEN 'church_visitors' THEN 'visitor_number'
  END;
  v_num text;
BEGIN
  EXECUTE format(
    'SELECT %L || ''-'' || lpad((COALESCE(max((regexp_match(t.%I, ''^%s-?(\\d+)$''))[1]::int), 0) + 1)::text, 4, ''0'') FROM public.%I t WHERE t.business_id = $1',
    p_prefix, v_col, p_prefix, p_table)
    INTO v_num USING p_biz;
  RETURN v_num;
END
$fn$;

-- Normalise the two test rows written with the broken format.
UPDATE public.church_people SET person_number = 'P-0001' WHERE person_number = 'P0001';
UPDATE public.church_members SET member_number = 'M-0001' WHERE member_number = 'M0001';