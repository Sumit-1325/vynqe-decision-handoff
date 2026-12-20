BEGIN;

CREATE INDEX sessions_active_family ON public.sessions (family_id) WHERE revoked_at IS NULL;

-- Only these functions may access an identity before tenant context is established.
CREATE FUNCTION public.login_account(login_email text)
RETURNS TABLE (user_id uuid, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id, password_hash FROM public.users WHERE email = login_email
$$;

CREATE FUNCTION public.session_identity(session_id uuid)
RETURNS TABLE (
  id uuid, name text, email text, role text, organization_id uuid,
  organization_name text, expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.id, u.name, u.email, u.role::text, u.organization_id, o.name, s.expires_at
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  LEFT JOIN public.organizations o ON o.id = u.organization_id
  WHERE s.id = session_id AND s.revoked_at IS NULL AND s.expires_at > now()
    AND s.organization_id IS NOT DISTINCT FROM u.organization_id
    AND u.active AND (u.organization_id IS NULL OR o.status = 'ACTIVE')
$$;

CREATE FUNCTION public.begin_session(
  account_id uuid, verified_hash text, token_hash text, lifetime_seconds integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
  new_id uuid := gen_random_uuid();
BEGIN
  SELECT organization_id INTO tenant FROM public.users
    WHERE id = account_id AND active AND password_hash = verified_hash FOR SHARE;

  IF NOT FOUND OR lifetime_seconds NOT BETWEEN 1 AND 2592000 THEN
    RETURN NULL;
  END IF;

  IF tenant IS NOT NULL THEN
    PERFORM 1 FROM public.organizations WHERE id = tenant AND status = 'ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  INSERT INTO public.sessions (id, family_id, user_id, organization_id, refresh_hash, expires_at)
  VALUES (new_id, new_id, account_id, tenant, token_hash, now() + make_interval(secs => lifetime_seconds));

  RETURN new_id;
END;
$$;

-- A null replacement logs out. Lock the family root before reading the current
-- token state so concurrent reuse also invalidates a just-issued replacement.
CREATE FUNCTION public.exchange_session(presented_hash text, replacement_hash text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  previous public.sessions%ROWTYPE;
  new_id uuid;
BEGIN
  SELECT * INTO previous FROM public.sessions WHERE refresh_hash = presented_hash;
  IF NOT FOUND THEN RETURN NULL; END IF;

  PERFORM 1 FROM public.users WHERE id = previous.user_id FOR SHARE;
  PERFORM 1 FROM public.organizations WHERE id = previous.organization_id FOR SHARE;
  PERFORM 1 FROM public.sessions WHERE id = previous.family_id FOR UPDATE;

  IF replacement_hash IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.session_identity(previous.id)
  ) THEN
    UPDATE public.sessions SET revoked_at = now()
    WHERE family_id = previous.family_id AND revoked_at IS NULL;
    RETURN NULL;
  END IF;

  UPDATE public.sessions SET revoked_at = now() WHERE id = previous.id;

  INSERT INTO public.sessions (family_id, user_id, organization_id, refresh_hash, expires_at)
  VALUES (previous.family_id, previous.user_id, previous.organization_id,
          replacement_hash, previous.expires_at)
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$$;

CREATE FUNCTION public.revoke_account_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    UPDATE public.sessions SET revoked_at = now() WHERE user_id = NEW.id AND revoked_at IS NULL;
  ELSE
    UPDATE public.sessions SET revoked_at = now() WHERE organization_id = NEW.id AND revoked_at IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER invalidate_user_sessions
AFTER UPDATE ON public.users FOR EACH ROW
WHEN (OLD.role IS DISTINCT FROM NEW.role OR OLD.active IS DISTINCT FROM NEW.active
  OR OLD.organization_id IS DISTINCT FROM NEW.organization_id
  OR OLD.password_hash IS DISTINCT FROM NEW.password_hash)
EXECUTE FUNCTION public.revoke_account_sessions();

CREATE TRIGGER invalidate_organization_sessions
AFTER UPDATE OF status ON public.organizations FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'SUSPENDED')
EXECUTE FUNCTION public.revoke_account_sessions();

REVOKE ALL ON FUNCTION public.login_account(text), public.session_identity(uuid),
  public.begin_session(uuid, text, text, integer), public.exchange_session(text, text),
  public.revoke_account_sessions() FROM PUBLIC;

COMMIT;
