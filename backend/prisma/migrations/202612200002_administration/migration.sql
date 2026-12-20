BEGIN;

-- Platform access returns directory fields only, never tenant credentials.
CREATE FUNCTION public.is_platform_admin(actor_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users WHERE id = actor_id AND active
      AND organization_id IS NULL AND role = 'SUPER_ADMIN'
  )
$$;

CREATE FUNCTION public.platform_organizations(actor_id uuid)
RETURNS TABLE (id uuid, name text, slug text, status text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT id, name, slug, status::text, created_at
  FROM public.organizations
  WHERE public.is_platform_admin(actor_id)
  ORDER BY name, id
$$;

CREATE FUNCTION public.provision_organization(
  actor_id uuid, request uuid, org_name text, org_slug text,
  admin_name text, admin_email text, password_digest text, destination text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
BEGIN
  IF NOT public.is_platform_admin(actor_id) THEN RETURN 'forbidden'; END IF;

  INSERT INTO public.organizations (name, slug)
  VALUES (org_name, org_slug) RETURNING id INTO tenant;

  INSERT INTO public.users (organization_id, name, email, password_hash, role)
  VALUES (tenant, admin_name, admin_email, password_digest, 'ORG_ADMIN');

  INSERT INTO public.webhook_configs (organization_id, version, alias, secret_ref)
  VALUES (tenant, 1, destination, 'MOCK_CREDENTIAL');

  INSERT INTO public.platform_events (actor, resource_id, event, request_id)
  VALUES (actor_id::text, tenant, 'ORGANIZATION_CREATED', request);
  RETURN tenant::text;
EXCEPTION WHEN unique_violation THEN
  -- The whole provisioning block rolls back on either duplicate.
  RETURN 'duplicate';
END;
$$;

CREATE FUNCTION public.set_organization_status(
  actor_id uuid, request uuid, tenant uuid, desired public."OrganizationStatus"
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT public.is_platform_admin(actor_id) THEN RETURN 'forbidden'; END IF;

  PERFORM 1 FROM public.organizations WHERE id = tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  UPDATE public.organizations SET status = desired WHERE id = tenant AND status <> desired;
  IF FOUND THEN
    INSERT INTO public.platform_events (actor, resource_id, event, request_id)
    VALUES (actor_id::text, tenant,
            CASE WHEN desired = 'ACTIVE' THEN 'ORGANIZATION_RESTORED' ELSE 'ORGANIZATION_SUSPENDED' END,
            request);
  END IF;
  RETURN tenant::text;
END;
$$;

-- Serialize tenant administration, then recheck membership after waiting.
-- Shared organization locks allow login while excluding suspension.
CREATE FUNCTION public.lock_administration(actor_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.current_organization();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text, 12));
  PERFORM 1 FROM public.organizations WHERE id = tenant AND status = 'ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  PERFORM 1 FROM public.users
  WHERE organization_id = tenant AND id = actor_id AND role = 'ORG_ADMIN' AND active;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN tenant;
END;
$$;

CREATE FUNCTION public.add_member(
  actor_id uuid, request uuid, member_name text, member_email text,
  password_digest text, member_role public."Role"
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.lock_administration(actor_id);
  member_id uuid;
BEGIN
  IF tenant IS NULL OR member_role = 'SUPER_ADMIN' THEN RETURN 'forbidden'; END IF;

  INSERT INTO public.users (organization_id, name, email, password_hash, role)
  VALUES (tenant, member_name, member_email, password_digest, member_role)
  RETURNING id INTO member_id;

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id, metadata)
  VALUES (tenant, actor_id::text, member_id, 'USER_CREATED', request,
          jsonb_build_object('role', member_role));
  RETURN member_id::text;
EXCEPTION WHEN unique_violation THEN
  RETURN 'duplicate';
END;
$$;

CREATE FUNCTION public.edit_member(
  actor_id uuid, request uuid, member_id uuid, new_role public."Role", enabled boolean
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.lock_administration(actor_id);
  previous_role public."Role";
  was_active boolean;
BEGIN
  IF tenant IS NULL OR new_role = 'SUPER_ADMIN' THEN RETURN 'forbidden'; END IF;

  SELECT role, active INTO previous_role, was_active
  FROM public.users WHERE organization_id = tenant AND id = member_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  new_role := coalesce(new_role, previous_role);
  enabled := coalesce(enabled, was_active);
  IF new_role = previous_role AND enabled = was_active THEN RETURN member_id::text; END IF;

  IF previous_role = 'ORG_ADMIN' AND was_active AND (NOT enabled OR new_role <> 'ORG_ADMIN')
     AND NOT EXISTS (
       SELECT 1 FROM public.users WHERE organization_id = tenant AND id <> member_id
         AND role = 'ORG_ADMIN' AND active
     ) THEN RETURN 'last_admin';
  END IF;

  UPDATE public.users SET role = new_role, active = enabled
  WHERE organization_id = tenant AND id = member_id;

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id, metadata)
  VALUES (tenant, actor_id::text, member_id, 'USER_UPDATED', request,
          jsonb_build_object('role', new_role, 'active', enabled));
  RETURN member_id::text;
END;
$$;

CREATE FUNCTION public.publish_destination(
  actor_id uuid, request uuid, destination text, expected integer
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.lock_administration(actor_id);
  current_version integer;
BEGIN
  IF tenant IS NULL THEN RETURN 'forbidden'; END IF;

  SELECT coalesce(max(version), 0) INTO current_version
  FROM public.webhook_configs WHERE organization_id = tenant;
  IF expected IS DISTINCT FROM current_version THEN RETURN 'stale'; END IF;

  INSERT INTO public.webhook_configs (organization_id, version, alias, secret_ref)
  VALUES (tenant, current_version + 1, destination, 'MOCK_CREDENTIAL');

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id, metadata)
  VALUES (tenant, actor_id::text, tenant, 'WEBHOOK_UPDATED', request,
          jsonb_build_object('version', current_version + 1));
  RETURN (current_version + 1)::text;
END;
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin(uuid), public.lock_administration(uuid),
        public.platform_organizations(uuid),
        public.provision_organization(uuid,uuid,text,text,text,text,text,text),
        public.set_organization_status(uuid,uuid,uuid,public."OrganizationStatus"),
        public.add_member(uuid,uuid,text,text,text,public."Role"),
        public.edit_member(uuid,uuid,uuid,public."Role",boolean),
        public.publish_destination(uuid,uuid,text,integer) FROM PUBLIC;

COMMIT;
