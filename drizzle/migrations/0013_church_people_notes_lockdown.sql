-- A project-wide default privilege gives `authenticated` full table-level rights on new tables,
-- which silently overrode the column-level grant meant to hide private notes.
-- Revoke the table-level grant and keep only the column list (notes excluded).
REVOKE ALL ON public.church_people FROM authenticated;
GRANT SELECT (id, business_id, person_number, full_name, phone, address, created_by, created_at, updated_at) ON public.church_people TO authenticated;