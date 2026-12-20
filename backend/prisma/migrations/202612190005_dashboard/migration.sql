BEGIN;

CREATE FUNCTION public.platform_counts(actor_id uuid)
RETURNS TABLE (organizations integer, active integer, suspended integer)
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT count(*)::int,
         (count(*) FILTER (WHERE status = 'ACTIVE'))::int,
         (count(*) FILTER (WHERE status = 'SUSPENDED'))::int
  FROM public.organizations
  HAVING EXISTS (
    SELECT 1 FROM public.users
    WHERE id = actor_id AND role = 'SUPER_ADMIN' AND active AND organization_id IS NULL
  )
$$;
REVOKE ALL ON FUNCTION public.platform_counts(uuid) FROM PUBLIC;

COMMIT;
