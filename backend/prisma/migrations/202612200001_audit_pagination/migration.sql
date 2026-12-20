CREATE INDEX audit_events_org_time_id ON audit_events (organization_id, occurred_at, id);
