-- Trigger checks run as the caller (so trusted functions are recognised); the write goes through a private helper.
CREATE OR REPLACE FUNCTION private.log_activity(_business uuid, _kind activity_kind, _desc text, _meta jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO activity_log (business_id, kind, description, meta) VALUES (_business, _kind, _desc, _meta);
$$;
REVOKE ALL ON FUNCTION private.log_activity(uuid, activity_kind, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.log_activity(uuid, activity_kind, text, jsonb) TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.tg_activity_products()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM private.log_activity(NEW.business_id, 'product_added', 'Added product: ' || NEW.name, jsonb_build_object('product_id', NEW.id));
  ELSIF (to_jsonb(NEW) - 'quantity' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'quantity' - 'updated_at') THEN
    PERFORM private.log_activity(NEW.business_id, 'product_updated', 'Updated product: ' || NEW.name, jsonb_build_object('product_id', NEW.id));
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.tg_activity_expenses()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
  PERFORM private.log_activity(NEW.business_id, 'expense', COALESCE(NEW.category_name, 'Expense') || ': ' || NEW.amount::text, jsonb_build_object('expense_id', NEW.id));
  RETURN NEW;
END $$;