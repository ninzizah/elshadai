-- Construction department -------------------------------------------------
ALTER TYPE public.business_type ADD VALUE IF NOT EXISTS 'construction';

DO $$ BEGIN
  CREATE TYPE public.construction_status AS ENUM ('planning','active','on_hold','completed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Projects ---------------------------------------------------------------
CREATE TABLE public.construction_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  beneficiary text,
  location text,
  project_type text,
  start_date date,
  expected_end_date date,
  actual_end_date date,
  budget numeric NOT NULL DEFAULT 0,
  responsible_name text,
  description text,
  status public.construction_status NOT NULL DEFAULT 'planning',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_projects TO authenticated;
GRANT ALL ON public.construction_projects TO service_role;
ALTER TABLE public.construction_projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read projects" ON public.construction_projects
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage projects" ON public.construction_projects
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_projects_updated BEFORE UPDATE ON public.construction_projects
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2. Stages -----------------------------------------------------------------
CREATE TABLE public.construction_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  weight numeric NOT NULL DEFAULT 1,
  planned_start date,
  planned_end date,
  actual_start date,
  actual_end date,
  progress_pct numeric NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_stages TO authenticated;
GRANT ALL ON public.construction_stages TO service_role;
ALTER TABLE public.construction_stages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read stages" ON public.construction_stages
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff update stage progress" ON public.construction_stages
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage stages" ON public.construction_stages
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_stages_updated BEFORE UPDATE ON public.construction_stages
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 3. Materials --------------------------------------------------------------
CREATE TABLE public.construction_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'piece',
  min_qty numeric NOT NULL DEFAULT 0,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_materials TO authenticated;
GRANT ALL ON public.construction_materials TO service_role;
ALTER TABLE public.construction_materials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read materials" ON public.construction_materials
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff add materials" ON public.construction_materials
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage materials" ON public.construction_materials
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_materials_updated BEFORE UPDATE ON public.construction_materials
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.construction_material_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.construction_materials(id) ON DELETE CASCADE,
  quantity numeric NOT NULL,
  used_on date NOT NULL DEFAULT current_date,
  note text,
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_material_usage TO authenticated;
GRANT ALL ON public.construction_material_usage TO service_role;
ALTER TABLE public.construction_material_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read usage" ON public.construction_material_usage
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff record usage" ON public.construction_material_usage
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage usage" ON public.construction_material_usage
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_usage_updated BEFORE UPDATE ON public.construction_material_usage
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 4. Suppliers --------------------------------------------------------------
CREATE TABLE public.construction_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_person text,
  phone text,
  address text,
  category text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_suppliers TO authenticated;
GRANT ALL ON public.construction_suppliers TO service_role;
ALTER TABLE public.construction_suppliers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction suppliers" ON public.construction_suppliers
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction suppliers" ON public.construction_suppliers
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_suppliers_updated BEFORE UPDATE ON public.construction_suppliers
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.construction_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.construction_suppliers(id) ON DELETE SET NULL,
  supplier_name text,
  material_id uuid REFERENCES public.construction_materials(id) ON DELETE SET NULL,
  description text NOT NULL,
  quantity numeric NOT NULL DEFAULT 1,
  unit text,
  unit_price numeric NOT NULL DEFAULT 0,
  amount numeric NOT NULL DEFAULT 0,
  amount_paid numeric NOT NULL DEFAULT 0,
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  purchase_date date NOT NULL DEFAULT current_date,
  receipt_url text,
  note text,
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_purchases TO authenticated;
GRANT ALL ON public.construction_purchases TO service_role;
ALTER TABLE public.construction_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction purchases" ON public.construction_purchases
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction purchases" ON public.construction_purchases
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_purchases_updated BEFORE UPDATE ON public.construction_purchases
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.construction_supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id uuid NOT NULL REFERENCES public.construction_purchases(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  paid_on date NOT NULL DEFAULT current_date,
  note text,
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_supplier_payments TO authenticated;
GRANT ALL ON public.construction_supplier_payments TO service_role;
ALTER TABLE public.construction_supplier_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction supplier payments" ON public.construction_supplier_payments
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction supplier payments" ON public.construction_supplier_payments
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_supplier_payments_updated BEFORE UPDATE ON public.construction_supplier_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 5. Project expenses -------------------------------------------------------
CREATE TABLE public.construction_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'other',
  description text NOT NULL,
  amount numeric NOT NULL,
  spent_on date NOT NULL DEFAULT current_date,
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  payee text,
  receipt_url text,
  note text,
  created_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_expenses TO authenticated;
GRANT ALL ON public.construction_expenses TO service_role;
ALTER TABLE public.construction_expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction expenses" ON public.construction_expenses
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction expenses" ON public.construction_expenses
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_expenses_updated BEFORE UPDATE ON public.construction_expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 6. Workers & attendance ---------------------------------------------------
CREATE TABLE public.construction_workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  job_role text,
  daily_rate numeric NOT NULL DEFAULT 0,
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_workers TO authenticated;
GRANT ALL ON public.construction_workers TO service_role;
ALTER TABLE public.construction_workers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction workers" ON public.construction_workers
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction workers" ON public.construction_workers
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_workers_updated BEFORE UPDATE ON public.construction_workers
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.construction_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.construction_workers(id) ON DELETE CASCADE,
  work_date date NOT NULL DEFAULT current_date,
  arrival_time time,
  departure_time time,
  status public.attendance_status NOT NULL DEFAULT 'present',
  hours_worked numeric NOT NULL DEFAULT 0,
  labor_cost numeric NOT NULL DEFAULT 0,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (worker_id, work_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_attendance TO authenticated;
GRANT ALL ON public.construction_attendance TO service_role;
ALTER TABLE public.construction_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction attendance" ON public.construction_attendance
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff record construction attendance" ON public.construction_attendance
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Staff update construction attendance" ON public.construction_attendance
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction attendance" ON public.construction_attendance
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_attendance_updated BEFORE UPDATE ON public.construction_attendance
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 7. Daily activity & evidence ---------------------------------------------
CREATE TABLE public.construction_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  activity_date date NOT NULL DEFAULT current_date,
  work_done text NOT NULL,
  problems text,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, activity_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_activity TO authenticated;
GRANT ALL ON public.construction_activity TO service_role;
ALTER TABLE public.construction_activity ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction activity" ON public.construction_activity
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff record construction activity" ON public.construction_activity
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Staff update construction activity" ON public.construction_activity
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction activity" ON public.construction_activity
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_activity_updated BEFORE UPDATE ON public.construction_activity
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.construction_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.construction_projects(id) ON DELETE CASCADE,
  stage_id uuid REFERENCES public.construction_stages(id) ON DELETE SET NULL,
  linked_type text,
  linked_id uuid,
  kind text NOT NULL DEFAULT 'photo',
  file_url text,
  caption text,
  taken_on date NOT NULL DEFAULT current_date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.construction_evidence TO authenticated;
GRANT ALL ON public.construction_evidence TO service_role;
ALTER TABLE public.construction_evidence ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business can read construction evidence" ON public.construction_evidence
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Staff add construction evidence" ON public.construction_evidence
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "Managers manage construction evidence" ON public.construction_evidence
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER construction_evidence_updated BEFORE UPDATE ON public.construction_evidence
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX construction_stages_project_idx ON public.construction_stages(project_id);
CREATE INDEX construction_materials_project_idx ON public.construction_materials(project_id);
CREATE INDEX construction_usage_project_idx ON public.construction_material_usage(project_id);
CREATE INDEX construction_purchases_project_idx ON public.construction_purchases(project_id);
CREATE INDEX construction_purchases_supplier_idx ON public.construction_purchases(supplier_id);
CREATE INDEX construction_expenses_project_idx ON public.construction_expenses(project_id);
CREATE INDEX construction_workers_project_idx ON public.construction_workers(project_id);
CREATE INDEX construction_attendance_project_idx ON public.construction_attendance(project_id, work_date);
CREATE INDEX construction_evidence_project_idx ON public.construction_evidence(project_id);