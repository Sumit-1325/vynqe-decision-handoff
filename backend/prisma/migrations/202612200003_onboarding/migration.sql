BEGIN;

-- Both entry points share the same writes. Only the platform wrapper accepts an actor.
CREATE FUNCTION public.create_workspace(
  actor_id uuid, request uuid, org_name text, org_slug text,
  admin_name text, admin_email text, password_digest text, destination text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid;
  founder uuid;
BEGIN
  INSERT INTO public.organizations (name, slug)
  VALUES (org_name, org_slug) RETURNING id INTO tenant;

  INSERT INTO public.users (organization_id, name, email, password_hash, role)
  VALUES (tenant, admin_name, admin_email, password_digest, 'ORG_ADMIN')
  RETURNING id INTO founder;

  INSERT INTO public.webhook_configs (organization_id, version, alias, secret_ref)
  VALUES (tenant, 1, destination, 'MOCK_CREDENTIAL');

  INSERT INTO public.platform_events (actor, resource_id, event, request_id)
  VALUES (coalesce(actor_id, founder)::text, tenant, 'ORGANIZATION_CREATED', request);

  IF actor_id IS NULL THEN
    INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id)
    VALUES (tenant, founder::text, tenant, 'ORGANIZATION_CREATED', request);
  END IF;
  RETURN tenant::text;
EXCEPTION WHEN unique_violation THEN
  RETURN 'duplicate';
END;
$$;

CREATE OR REPLACE FUNCTION public.provision_organization(
  actor_id uuid, request uuid, org_name text, org_slug text,
  admin_name text, admin_email text, password_digest text, destination text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT public.is_platform_admin(actor_id) THEN RETURN 'forbidden'; END IF;
  RETURN public.create_workspace(actor_id, request, org_name, org_slug,
                                 admin_name, admin_email, password_digest, destination);
END;
$$;

CREATE FUNCTION public.register_workspace(
  request uuid, org_name text, admin_name text, admin_email text,
  password_digest text, destination text
) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT public.create_workspace(NULL, request, org_name, 'org-' || gen_random_uuid()::text,
                                 admin_name, admin_email, password_digest, destination)
$$;

CREATE TABLE public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (email <> '' AND email = lower(btrim(email))),
  role public."Role" NOT NULL CHECK (role IN ('MANAGER','VIEWER')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz(3) NOT NULL,
  accepted_at timestamptz(3),
  revoked_at timestamptz(3),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);

CREATE UNIQUE INDEX invitations_pending_email ON public.invitations (organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY invitation_tenant ON public.invitations
  USING (organization_id = public.current_organization())
  WITH CHECK (organization_id = public.current_organization());

CREATE FUNCTION public.issue_invitation(
  actor_id uuid, request uuid, recipient text, assigned public."Role", digest text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.lock_administration(actor_id);
  invitation uuid;
BEGIN
  IF tenant IS NULL THEN RETURN 'forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE email = recipient) THEN RETURN 'duplicate'; END IF;

  UPDATE public.invitations SET revoked_at = clock_timestamp()
  WHERE organization_id = tenant AND email = recipient AND expires_at <= clock_timestamp()
    AND revoked_at IS NULL AND accepted_at IS NULL;

  INSERT INTO public.invitations (organization_id, email, role, token_hash, expires_at)
  VALUES (tenant, recipient, assigned, digest, clock_timestamp() + interval '24 hours')
  RETURNING id INTO invitation;

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id)
  VALUES (tenant, actor_id::text, invitation, 'INVITATION_CREATED', request);
  RETURN invitation::text;
EXCEPTION WHEN unique_violation THEN
  RETURN 'duplicate';
END;
$$;

-- A null replacement revokes the invitation. A resend replaces the digest in place.
CREATE FUNCTION public.change_invitation(
  actor_id uuid, request uuid, invitation uuid, replacement text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := public.lock_administration(actor_id);
BEGIN
  IF tenant IS NULL THEN RETURN 'forbidden'; END IF;

  UPDATE public.invitations
  SET token_hash = coalesce(replacement, token_hash),
      revoked_at = CASE WHEN replacement IS NULL THEN clock_timestamp() END,
      expires_at = CASE WHEN replacement IS NULL THEN expires_at
                        ELSE clock_timestamp() + interval '24 hours' END
  WHERE id = invitation AND organization_id = tenant AND expires_at > clock_timestamp()
    AND accepted_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RETURN 'missing'; END IF;

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id)
  VALUES (tenant, actor_id::text, invitation,
          CASE WHEN replacement IS NULL THEN 'INVITATION_REVOKED' ELSE 'INVITATION_RESENT' END,
          request);
  RETURN invitation::text;
END;
$$;

CREATE FUNCTION public.accept_invitation(
  request uuid, digest text, member_name text, password_digest text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  invitation public.invitations%ROWTYPE;
  member_id uuid;
BEGIN
  -- Recheck after waiting for any concurrent acceptance, resend or revocation.
  SELECT i.* INTO invitation FROM public.invitations i
  JOIN public.organizations o ON o.id = i.organization_id
  WHERE i.token_hash = digest AND o.status = 'ACTIVE'
    AND i.revoked_at IS NULL AND i.accepted_at IS NULL
  FOR SHARE OF o FOR UPDATE OF i;

  IF NOT FOUND OR invitation.expires_at <= clock_timestamp() THEN RETURN 'missing'; END IF;

  INSERT INTO public.users (organization_id, name, email, password_hash, role)
  VALUES (invitation.organization_id, member_name, invitation.email, password_digest, invitation.role)
  RETURNING id INTO member_id;

  UPDATE public.invitations SET accepted_at = clock_timestamp() WHERE id = invitation.id;

  INSERT INTO public.audit_events (organization_id, actor, resource_id, event, request_id)
  VALUES (invitation.organization_id, member_id::text, invitation.id, 'INVITATION_ACCEPTED', request);
  RETURN member_id::text;
EXCEPTION WHEN unique_violation THEN
  RETURN 'duplicate';
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace(uuid,uuid,text,text,text,text,text,text),
  public.register_workspace(uuid,text,text,text,text,text),
  public.issue_invitation(uuid,uuid,text,public."Role",text),
  public.change_invitation(uuid,uuid,uuid,text),
  public.accept_invitation(uuid,text,text,text) FROM PUBLIC;

COMMIT;
