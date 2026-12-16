DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_type') THEN
    CREATE TYPE public.product_type AS ENUM ('resale', 'ingredient', 'produced');
  END IF;
END $$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_type public.product_type NOT NULL DEFAULT 'resale';

CREATE INDEX IF NOT EXISTS products_business_type_idx ON public.products (business_id, product_type);