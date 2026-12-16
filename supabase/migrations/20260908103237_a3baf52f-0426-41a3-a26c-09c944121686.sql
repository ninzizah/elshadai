
CREATE OR REPLACE FUNCTION public.gl_post(
  p_business_id uuid, p_date date, p_memo text, p_source_type text, p_source_id uuid, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entry uuid; v_debit numeric := 0; v_credit numeric := 0; v_line jsonb;
BEGIN
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := v_debit + round(COALESCE((v_line->>'debit')::numeric, 0), 2);
    v_credit := v_credit + round(COALESCE((v_line->>'credit')::numeric, 0), 2);
  END LOOP;
  IF round(v_debit, 2) <> round(v_credit, 2) THEN
    RAISE EXCEPTION 'Journal entry not balanced: debit % credit %', v_debit, v_credit;
  END IF;
  IF v_debit = 0 THEN RETURN NULL; END IF;

  DELETE FROM public.journal_entries
   WHERE business_id = p_business_id AND source_type = p_source_type AND source_id = p_source_id;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
  VALUES (p_business_id, p_date, p_memo, p_source_type, p_source_id)
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_entry, p_business_id, (x.val->>'account_id')::uuid,
         round(COALESCE((x.val->>'debit')::numeric, 0), 2),
         round(COALESCE((x.val->>'credit')::numeric, 0), 2),
         x.val->>'memo'
  FROM (SELECT jsonb_array_elements(p_lines) AS val) x
  WHERE round(COALESCE((x.val->>'debit')::numeric,0),2) <> 0
     OR round(COALESCE((x.val->>'credit')::numeric,0),2) <> 0;

  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.gl_post(uuid, date, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
