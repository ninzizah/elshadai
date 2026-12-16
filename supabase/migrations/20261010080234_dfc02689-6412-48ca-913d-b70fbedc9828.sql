CREATE OR REPLACE FUNCTION private.tg_church_service_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM businesses WHERE id = OLD.business_id) THEN
      PERFORM write_audit(OLD.business_id, 'church_service', OLD.id, 'deleted', to_jsonb(OLD), NULL, NULL);
    END IF;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM write_audit(NEW.business_id, 'church_service', NEW.id, 'updated', to_jsonb(OLD), to_jsonb(NEW), NULL);
  ELSE
    PERFORM write_audit(NEW.business_id, 'church_service', NEW.id, 'created', NULL, to_jsonb(NEW), NULL);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.tg_church_worship_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM businesses WHERE id = OLD.business_id) THEN
      PERFORM write_audit(OLD.business_id, TG_TABLE_NAME, OLD.id, 'deleted', to_jsonb(OLD), NULL, NULL);
    END IF;
    RETURN OLD;
  END IF;
  PERFORM write_audit(NEW.business_id, TG_TABLE_NAME, NEW.id, lower(TG_OP), CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW), NULL);
  RETURN NEW;
END $$;