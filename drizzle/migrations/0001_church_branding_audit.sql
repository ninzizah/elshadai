CREATE OR REPLACE FUNCTION private.tg_church_branding_stamp() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_by := auth.uid(); NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER church_branding_stamp BEFORE INSERT OR UPDATE ON public.church_branding FOR EACH ROW EXECUTE FUNCTION private.tg_church_branding_stamp();

CREATE OR REPLACE FUNCTION private.tg_church_branding_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM businesses WHERE id = OLD.business_id) THEN
      PERFORM write_audit(OLD.business_id, 'church_branding', OLD.business_id, 'deleted', to_jsonb(OLD), NULL, NULL);
    END IF;
    RETURN OLD;
  END IF;
  PERFORM write_audit(NEW.business_id, 'church_branding', NEW.business_id, lower(TG_OP), CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW), NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER church_branding_audit AFTER INSERT OR UPDATE OR DELETE ON public.church_branding FOR EACH ROW EXECUTE FUNCTION private.tg_church_branding_audit();