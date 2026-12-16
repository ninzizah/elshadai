
DROP VIEW IF EXISTS public.admin_overview_stats;

CREATE VIEW public.admin_overview_stats
WITH (security_invoker = true) AS
SELECT
  (SELECT count(DISTINCT owner_id) FROM public.businesses) AS total_users,
  (SELECT count(*) FROM public.businesses) AS total_businesses,
  (SELECT count(*) FROM public.businesses WHERE status = 'active') AS active_businesses,
  (SELECT count(*) FROM public.businesses WHERE status = 'suspended') AS suspended_businesses,
  (SELECT count(*) FROM public.businesses WHERE last_active_at > now() - interval '30 days') AS active_last_30d,
  (SELECT count(*) FROM public.products) AS total_products,
  (SELECT count(*) FROM public.sales) AS total_sales,
  (SELECT coalesce(sum(total),0) FROM public.sales) AS total_revenue,
  (SELECT count(*) FROM public.businesses WHERE created_at > now() - interval '7 days') AS new_businesses_7d,
  (SELECT count(*) FROM public.businesses WHERE created_at > now() - interval '30 days') AS new_businesses_30d;

GRANT SELECT ON public.admin_overview_stats TO authenticated;
