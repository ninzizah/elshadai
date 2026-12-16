ALTER TYPE public.business_type ADD VALUE IF NOT EXISTS 'school';

CREATE TABLE public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id),
  full_name text NOT NULL,
  student_code text,
  class_name text,
  guardian_name text,
  guardian_phone text,
  status text NOT NULL DEFAULT 'active',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.students TO authenticated;
GRANT ALL ON public.students TO service_role;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers manage students" ON public.students FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER students_updated_at BEFORE UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX students_business_idx ON public.students(business_id);

CREATE TABLE public.student_fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'charge',
  term text,
  description text NOT NULL,
  amount numeric NOT NULL,
  due_date date,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_fees TO authenticated;
GRANT ALL ON public.student_fees TO service_role;
ALTER TABLE public.student_fees ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers read fees" ON public.student_fees FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());
CREATE INDEX student_fees_student_idx ON public.student_fees(student_id);

CREATE TABLE public.student_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id),
  receipt_no text,
  note text,
  paid_on date NOT NULL DEFAULT (now()::date),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_payments TO authenticated;
GRANT ALL ON public.student_payments TO service_role;
ALTER TABLE public.student_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers read payments" ON public.student_payments FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());
CREATE INDEX student_payments_student_idx ON public.student_payments(student_id);

CREATE TABLE public.school_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_suppliers TO authenticated;
GRANT ALL ON public.school_suppliers TO service_role;
ALTER TABLE public.school_suppliers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers manage suppliers" ON public.school_suppliers FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER school_suppliers_updated_at BEFORE UPDATE ON public.school_suppliers FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.school_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.school_suppliers(id),
  supplier_name text,
  description text NOT NULL,
  category_name text,
  amount numeric NOT NULL,
  amount_paid numeric NOT NULL DEFAULT 0,
  purchase_date date NOT NULL DEFAULT (now()::date),
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_purchases TO authenticated;
GRANT ALL ON public.school_purchases TO service_role;
ALTER TABLE public.school_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers read purchases" ON public.school_purchases FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER school_purchases_updated_at BEFORE UPDATE ON public.school_purchases FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.school_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  period_month date NOT NULL,
  category_name text NOT NULL,
  planned_amount numeric NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, period_month, category_name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_budgets TO authenticated;
GRANT ALL ON public.school_budgets TO service_role;
ALTER TABLE public.school_budgets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers manage budgets" ON public.school_budgets FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER school_budgets_updated_at BEFORE UPDATE ON public.school_budgets FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
