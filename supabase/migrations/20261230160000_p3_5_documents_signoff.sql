-- Roadmap 9 + 13: versioned ledger-based snapshots, universal supporting-document register,
-- append-only reviewer sign-off.

CREATE TABLE IF NOT EXISTS public.finance_report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  report_date date NOT NULL,
  version integer NOT NULL DEFAULT 1,
  period_from date NOT NULL,
  period_to date NOT NULL,
  source text NOT NULL DEFAULT 'gl',
  source_hash text NOT NULL,
  data jsonb NOT NULL,
  note text,
  saved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, report_date, version)
);
ALTER TABLE public.finance_report_snapshots ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.finance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  source_id uuid,
  journal_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  doc_type text NOT NULL DEFAULT 'receipt',
  reference_no text,
  title text NOT NULL,
  file_name text,
  file_path text,
  mime_type text,
  file_size bigint,
  sha256 text,
  note text,
  uploaded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_documents ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.finance_signoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('monthly','annual','period_close','statement')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  snapshot_id uuid REFERENCES public.finance_report_snapshots(id) ON DELETE SET NULL,
  statement_hash text NOT NULL,
  reviewer_id uuid NOT NULL,
  reviewer_name text,
  note text,
  signed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_signoffs ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.finance_report_snapshots;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_report_snapshots
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();
DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.finance_documents;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_documents
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();
DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.finance_signoffs;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_signoffs
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();

DROP POLICY IF EXISTS "finance readers see snapshots" ON public.finance_report_snapshots;
CREATE POLICY "finance readers see snapshots" ON public.finance_report_snapshots
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS "finance readers see documents" ON public.finance_documents;
CREATE POLICY "finance readers see documents" ON public.finance_documents
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS "finance readers see signoffs" ON public.finance_signoffs;
CREATE POLICY "finance readers see signoffs" ON public.finance_signoffs
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());

REVOKE ALL ON public.finance_report_snapshots, public.finance_documents, public.finance_signoffs FROM PUBLIC, anon;
GRANT SELECT ON public.finance_report_snapshots, public.finance_documents, public.finance_signoffs TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.finance_report_snapshots, public.finance_documents, public.finance_signoffs FROM authenticated;

CREATE OR REPLACE FUNCTION public.save_finance_snapshot(p_from date, p_to date, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.gl_owner_business_id(); v_hash text; v_data jsonb;
        v_date date := current_date; v_ver integer; v_id uuid;
BEGIN
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to THEN RAISE EXCEPTION 'Invalid range'; END IF;

  v_data := public.finance_evidence_package(p_from, p_to);
  v_hash := encode(extensions.digest(v_data::text, 'sha256'), 'hex');
  SELECT COALESCE(MAX(version), 0) + 1 INTO v_ver
    FROM public.finance_report_snapshots
   WHERE business_id = v_biz AND report_date = v_date;

  INSERT INTO public.finance_report_snapshots(
    business_id, report_date, version, period_from, period_to, source,
    source_hash, data, note, saved_by)
  VALUES (v_biz, v_date, v_ver, COALESCE(p_from, '1900-01-01'::date), COALESCE(p_to, current_date), 'gl', v_hash,
          jsonb_build_object('hash', v_hash, 'generated_at', now(), 'evidence', v_data),
          NULLIF(btrim(p_note), ''), auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_biz, 'finance_report_snapshot', v_id, 'saved', NULL,
    jsonb_build_object('period_from', p_from, 'period_to', p_to, 'version', v_ver, 'source_hash', v_hash),
    NULLIF(btrim(p_note), ''));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_finance_snapshot(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_finance_snapshot(date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_sign_off(
  p_snapshot_id uuid, p_scope text, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.gl_owner_business_id(); v_snap record; v_id uuid;
BEGIN
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_scope NOT IN ('monthly','annual','period_close','statement') THEN RAISE EXCEPTION 'Invalid scope'; END IF;
  SELECT * INTO v_snap FROM public.finance_report_snapshots WHERE id = p_snapshot_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Snapshot not found'; END IF;

  INSERT INTO public.finance_signoffs(
    business_id, scope, period_start, period_end, snapshot_id, statement_hash,
    reviewer_id, reviewer_name, note)
  VALUES (v_biz, p_scope, v_snap.period_from, v_snap.period_to, v_snap.id,
          v_snap.source_hash, auth.uid(),
          (SELECT owner_name FROM public.businesses WHERE id = v_biz),
          NULLIF(btrim(p_note), ''))
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_biz, 'finance_signoff', v_id, 'signed', NULL,
    jsonb_build_object('scope', p_scope, 'snapshot_id', p_snapshot_id, 'statement_hash', v_snap.source_hash),
    NULLIF(btrim(p_note), ''));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.finance_sign_off(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_sign_off(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_finance_document(
  p_source_type text, p_source_id uuid, p_doc_type text, p_reference_no text,
  p_title text, p_file_name text DEFAULT NULL, p_file_path text DEFAULT NULL,
  p_mime_type text DEFAULT NULL, p_file_size bigint DEFAULT NULL,
  p_sha256 text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.gl_owner_business_id(); v_id uuid; v_journal uuid;
BEGIN
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_title IS NULL OR btrim(p_title) = '' THEN RAISE EXCEPTION 'A title is required'; END IF;
  IF p_source_id IS NOT NULL THEN
    SELECT id INTO v_journal FROM public.journal_entries
     WHERE business_id = v_biz AND source_id = p_source_id AND reversed_at IS NULL LIMIT 1;
  END IF;

  INSERT INTO public.finance_documents(
    business_id, source_type, source_id, journal_id, doc_type, reference_no, title,
    file_name, file_path, mime_type, file_size, sha256, note, uploaded_by)
  VALUES (v_biz, p_source_type, p_source_id, v_journal, p_doc_type, p_reference_no,
          btrim(p_title), p_file_name, p_file_path, p_mime_type, p_file_size, p_sha256,
          NULLIF(btrim(p_note), ''), auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_biz, 'finance_document', v_id, 'registered', NULL,
    jsonb_build_object('source_type', p_source_type, 'source_id', p_source_id,
                       'reference_no', p_reference_no, 'title', btrim(p_title), 'file_path', p_file_path),
    NULLIF(btrim(p_note), ''));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.register_finance_document(text, uuid, text, text, text, text, text, text, bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_finance_document(text, uuid, text, text, text, text, text, text, bigint, text, text) TO authenticated;
