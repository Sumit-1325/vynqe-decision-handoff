BEGIN;

-- The publisher can discover due work across tenants, but receives no business data.
CREATE FUNCTION public.lease_dispatches()
RETURNS TABLE (organization_id uuid, action_id uuid, cycle integer, lease_until timestamptz)
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH due AS (
    SELECT o.id
    FROM public.outbox o
    JOIN public.actions a ON (a.organization_id, a.id, a.cycle) =
                             (o.organization_id, o.action_id, o.cycle)
    JOIN public.organizations org ON org.id = o.organization_id
    WHERE org.status = 'ACTIVE'
      AND o.available_at <= now()
      AND (o.lease_until IS NULL OR o.lease_until <= now())
      AND (a.next_run_at IS NULL OR a.next_run_at <= now())
      AND (a.status IN ('PENDING_DISPATCH', 'QUEUED', 'RETRY_SCHEDULED')
           OR (a.status = 'PROCESSING' AND a.lease_until <= now()))
    ORDER BY o.available_at, o.id
    LIMIT 20
    FOR UPDATE OF o SKIP LOCKED
  )
  UPDATE public.outbox o
  SET lease_until = now() + interval '15 seconds'
  FROM due WHERE o.id = due.id
  RETURNING o.organization_id, o.action_id, o.cycle, o.lease_until
$$;

REVOKE ALL ON FUNCTION public.lease_dispatches() FROM PUBLIC;
CREATE INDEX outbox_reconcile_due ON public.outbox (available_at, id);

COMMIT;
