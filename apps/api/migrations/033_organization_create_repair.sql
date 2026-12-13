-- Repair production databases where migration 032 was recorded before its DDL ran.
ALTER TABLE organization_change_requests
  ADD COLUMN IF NOT EXISTS new_kind text CHECK (new_kind IN ('unit','position'));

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
    CHECK (action IN ('create','archive','restore','rename','move'));
END
$migration$;

DROP INDEX IF EXISTS organization_change_requests_pending_node_uq;
CREATE UNIQUE INDEX organization_change_requests_pending_node_uq
  ON organization_change_requests(node_id)
  WHERE status = 'pending_approval' AND action <> 'create';
