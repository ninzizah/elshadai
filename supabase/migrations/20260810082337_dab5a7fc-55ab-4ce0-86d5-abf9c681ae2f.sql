CREATE TABLE public.beverages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'liter',
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, recipe_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.beverages TO authenticated;
GRANT ALL ON public.beverages TO service_role;

ALTER TABLE public.beverages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Business members can view beverages"
ON public.beverages FOR SELECT TO authenticated
USING (business_id = public.current_business_id());

CREATE POLICY "Managers can insert beverages"
ON public.beverages FOR INSERT TO authenticated
WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

CREATE POLICY "Managers can update beverages"
ON public.beverages FOR UPDATE TO authenticated
USING (business_id = public.current_business_id() AND public.is_manager())
WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

CREATE POLICY "Managers can delete beverages"
ON public.beverages FOR DELETE TO authenticated
USING (business_id = public.current_business_id() AND public.is_manager());

CREATE INDEX idx_beverages_business ON public.beverages(business_id);

CREATE TRIGGER beverages_set_updated_at
BEFORE UPDATE ON public.beverages
FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();