BEGIN;

-- Refuse to choose between multiple active credentials for the same organization.
LOCK TABLE public.api_keys IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT organization_id FROM public.api_keys
    WHERE revoked_at IS NULL
    GROUP BY organization_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Multiple active ingestion keys for one organization';
  END IF;
END;
$$;

ALTER TABLE public.organizations ADD COLUMN ingestion_key_hash text;
CREATE UNIQUE INDEX organizations_ingestion_key_hash_key
  ON public.organizations (ingestion_key_hash);

UPDATE public.organizations AS org
SET ingestion_key_hash = key.secret_hash
FROM public.api_keys AS key
WHERE key.organization_id = org.id AND key.revoked_at IS NULL;

DROP TABLE public.api_keys;

-- Resolve the tenant before setting transaction-local RLS context.
CREATE FUNCTION public.ingestion_organization(digest text) RETURNS uuid
LANGUAGE sql STABLE STRICT SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT id FROM public.organizations
  WHERE ingestion_key_hash = digest AND status = 'ACTIVE'
$$;

REVOKE ALL ON FUNCTION public.ingestion_organization(text) FROM PUBLIC;

COMMIT;
