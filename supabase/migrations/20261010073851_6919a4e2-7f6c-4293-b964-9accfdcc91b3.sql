REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.church_user_roles FROM authenticated;
REVOKE ALL ON public.church_user_roles FROM anon;