CREATE OR REPLACE FUNCTION public.produce_recipe(
  p_recipe_id uuid,
  p_quantity numeric,
  p_department_id uuid DEFAULT NULL,
  p_wasted numeric DEFAULT 0,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_business_id uuid;
  v_recipe RECORD;
  v_product_id uuid;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF COALESCE(p_quantity,0) <= 0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;

  SELECT * INTO v_recipe FROM public.recipes
   WHERE id = p_recipe_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;

  v_product_id := v_recipe.output_product_id;

  IF v_product_id IS NULL THEN
    SELECT id INTO v_product_id FROM public.products
     WHERE business_id = v_business_id AND lower(name) = lower(v_recipe.name)
       AND product_type IN ('produced','resale')
     ORDER BY created_at LIMIT 1;
  END IF;

  IF v_product_id IS NULL THEN
    INSERT INTO public.products (business_id, name, unit, buying_price, selling_price,
      quantity, min_stock_level, product_type, department_id, is_active)
    VALUES (v_business_id, v_recipe.name, v_recipe.unit, 0, 0, 0, 0, 'produced',
      COALESCE(p_department_id, v_recipe.department_id), true)
    RETURNING id INTO v_product_id;
  END IF;

  UPDATE public.recipes SET output_product_id = v_product_id
   WHERE id = v_recipe.id AND output_product_id IS DISTINCT FROM v_product_id;

  UPDATE public.products SET product_type = 'produced'
   WHERE id = v_product_id AND product_type <> 'produced';

  RETURN public.record_production(
    v_product_id,
    p_quantity,
    COALESCE(p_department_id, v_recipe.department_id),
    COALESCE(p_wasted, 0),
    0,
    CURRENT_DATE,
    p_note
  );
END $$;

GRANT EXECUTE ON FUNCTION public.produce_recipe(uuid, numeric, uuid, numeric, text) TO authenticated;