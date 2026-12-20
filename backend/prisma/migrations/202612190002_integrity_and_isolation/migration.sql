BEGIN;

ALTER TABLE users
  ADD CONSTRAINT normalized_email CHECK (email = lower(btrim(email)) AND email <> ''),
  ADD CONSTRAINT role_matches_organization CHECK (
    (role = 'SUPER_ADMIN') = (organization_id IS NULL)
  );

-- A nullable composite foreign key alone would skip checks for platform sessions.
CREATE FUNCTION verify_session_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = NEW.user_id
      AND organization_id IS NOT DISTINCT FROM NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'Invalid session owner' USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER session_owner
BEFORE INSERT OR UPDATE OF user_id, organization_id ON sessions
FOR EACH ROW EXECUTE FUNCTION verify_session_owner();

ALTER TABLE sessions ADD CONSTRAINT valid_expiry CHECK (expires_at > created_at);

ALTER TABLE api_keys
  ALTER COLUMN scopes SET NOT NULL,
  ADD CONSTRAINT ingestion_only CHECK (scopes = ARRAY['decisions:create']);

ALTER TABLE webhook_configs ADD CONSTRAINT positive_version CHECK (version > 0);

CREATE FUNCTION valid_reason_codes(codes text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT cardinality(codes) > 0 AND NOT EXISTS (
    SELECT 1 FROM unnest(codes) AS code WHERE code IS NULL OR code !~ '[^[:space:]]'
  )
$$;

ALTER TABLE decisions
  ALTER COLUMN reason_codes SET NOT NULL,
  ADD CONSTRAINT valid_recommendation CHECK (
    approval_required AND valid_reason_codes(reason_codes)
    AND customer_ref ~ '[^[:space:]]'
    AND decision ~ '[^[:space:]]'
    AND recommended_action ~ '[^[:space:]]'
  ),
  ADD CONSTRAINT review_has_actor_and_time CHECK (
    (review_status = 'PENDING_APPROVAL' AND reviewer_id IS NULL AND reviewed_at IS NULL)
    OR (review_status <> 'PENDING_APPROVAL' AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  ADD CONSTRAINT rejection_has_reason CHECK (
    (review_status <> 'REJECTED' AND rejection_reason IS NULL AND comment IS NULL)
    OR (review_status = 'REJECTED' AND rejection_reason IS NOT NULL
      AND (rejection_reason <> 'OTHER' OR coalesce(comment, '') ~ '[^[:space:]]'))
  );

-- Once reviewed, a decision cannot be reopened or assigned a different reviewer.
CREATE FUNCTION protect_review() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.review_status <> 'PENDING_APPROVAL' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Review already completed' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER final_review
BEFORE UPDATE ON decisions
FOR EACH ROW EXECUTE FUNCTION protect_review();

CREATE FUNCTION require_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.decisions
    WHERE organization_id = NEW.organization_id AND id = NEW.decision_id
      AND review_status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'Approved decision required' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER action_requires_approval
BEFORE INSERT OR UPDATE OF organization_id, decision_id ON actions
FOR EACH ROW EXECUTE FUNCTION require_approval();

ALTER TABLE actions ADD CONSTRAINT positive_action_cycle CHECK (cycle > 0);
ALTER TABLE outbox ADD CONSTRAINT positive_outbox_cycle CHECK (cycle > 0);

ALTER TABLE attempts
  ADD CONSTRAINT positive_attempt CHECK (attempt_no > 0),
  ADD CONSTRAINT valid_http_status CHECK (http_status BETWEEN 100 AND 599),
  ADD CONSTRAINT valid_attempt_time CHECK (finished_at >= started_at);

CREATE INDEX outbox_due ON outbox (available_at) WHERE published_at IS NULL;

-- PostgreSQL resets a local custom setting to an empty string on a reused connection.
CREATE FUNCTION current_organization() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.organization_id', true), '')::uuid
$$;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_access ON organizations
  USING (id = current_organization())
  WITH CHECK (id = current_organization());

DO $$
DECLARE
  relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[
    'users', 'sessions', 'api_keys', 'webhook_configs', 'decisions',
    'actions', 'outbox', 'attempts', 'audit_events', 'mock.mock_receipts'
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', relation_name::regclass);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', relation_name::regclass);
    EXECUTE format(
      'CREATE POLICY tenant_access ON %s
         USING (organization_id = public.current_organization())
         WITH CHECK (organization_id = public.current_organization())',
      relation_name::regclass
    );
  END LOOP;
END;
$$;

-- Platform operations and receipt storage require separate, narrowly scoped access.
REVOKE ALL ON platform_events FROM PUBLIC;
REVOKE ALL ON SCHEMA mock FROM PUBLIC;
REVOKE ALL ON mock.mock_receipts FROM PUBLIC;

COMMIT;
