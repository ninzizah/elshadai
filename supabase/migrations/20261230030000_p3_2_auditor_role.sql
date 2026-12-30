-- P3.2: read-only auditor role.
-- Adds 'auditor' to staff_role, grants scoped finance reads, and blocks all writes
-- (including through SECURITY DEFINER RPCs) whenever the JWT belongs to an auditor.

ALTER TYPE public.staff_role ADD VALUE IF NOT EXISTS 'auditor';

CREATE OR REPLACE FUNCTION public.is_auditor()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE user_id = auth.uid() AND is_active AND role::text = 'auditor'
  );
$$;
REVOKE ALL ON FUNCTION public.is_auditor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_auditor() TO authenticated;

CREATE OR REPLACE FUNCTION private.assert_not_auditor()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_auditor() THEN
    RAISE EXCEPTION 'Auditor role is read-only';
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.assert_not_auditor() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.tg_auditor_readonly_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.assert_not_auditor();
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION private.tg_auditor_readonly_guard() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace
       AND c.relkind = 'r'
       AND NOT EXISTS (
         SELECT 1 FROM pg_trigger tg
          WHERE tg.tgrelid = c.oid AND tg.tgname = 'auditor_readonly_guard'
       )
  LOOP
    EXECUTE format(
      'CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()',
      t.relname
    );
  END LOOP;
END $$;

-- Finance read RPCs and GL tables: owner OR active auditor.
CREATE OR REPLACE FUNCTION public.gl_owner_business_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT id FROM public.businesses WHERE owner_id = auth.uid() LIMIT 1),
    (SELECT s.business_id FROM public.staff_profiles s
      WHERE s.user_id = auth.uid() AND s.is_active AND s.role::text = 'auditor' LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.gl_owner_business_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_owner_business_id() TO authenticated;

DROP POLICY IF EXISTS "Finance readers see chart of accounts" ON public.gl_accounts;
CREATE POLICY "Finance readers see chart of accounts" ON public.gl_accounts
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());

DROP POLICY IF EXISTS "Finance readers see own journal" ON public.journal_entries;
CREATE POLICY "Finance readers see own journal" ON public.journal_entries
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());

DROP POLICY IF EXISTS "Finance readers see own journal lines" ON public.journal_lines;
CREATE POLICY "Finance readers see own journal lines" ON public.journal_lines
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());
