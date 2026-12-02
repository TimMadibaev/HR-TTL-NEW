ALTER TABLE organization_change_requests
  DROP CONSTRAINT organization_change_requests_action_check;

ALTER TABLE organization_change_requests
  ADD CONSTRAINT organization_change_requests_action_check
  CHECK (action IN ('archive','restore','rename','move'));

ALTER TABLE organization_change_requests
  ADD COLUMN new_name text,
  ADD COLUMN new_parent_id text REFERENCES organization_nodes(id);

ALTER TABLE organization_audit_events
  DROP CONSTRAINT organization_audit_events_event_type_check;

ALTER TABLE organization_audit_events
  ADD CONSTRAINT organization_audit_events_event_type_check
  CHECK (event_type IN ('request_created','approved','rejected','conflicted','applied','renamed','moved'));
