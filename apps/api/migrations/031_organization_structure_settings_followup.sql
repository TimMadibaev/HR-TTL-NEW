-- 027 was already recorded in some production databases before the
-- rename/move fields were added. Bring those databases to the same shape.
ALTER TABLE organization_change_requests
  ADD COLUMN IF NOT EXISTS new_name text,
  ADD COLUMN IF NOT EXISTS new_parent_id text REFERENCES organization_nodes(id);

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'organization_change_requests'::regclass
      AND conname = 'organization_change_requests_action_check'
  ) THEN
    ALTER TABLE organization_change_requests
      DROP CONSTRAINT organization_change_requests_action_check;
  END IF;

  ALTER TABLE organization_change_requests
    ADD CONSTRAINT organization_change_requests_action_check
    CHECK (action IN ('archive','restore','rename','move'));
END
$migration$;

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'organization_audit_events'::regclass
      AND conname = 'organization_audit_events_event_type_check'
  ) THEN
    ALTER TABLE organization_audit_events
      DROP CONSTRAINT organization_audit_events_event_type_check;
  END IF;

  ALTER TABLE organization_audit_events
    ADD CONSTRAINT organization_audit_events_event_type_check
    CHECK (event_type IN ('request_created','approved','rejected','conflicted','applied','renamed','moved'));
END
$migration$;
