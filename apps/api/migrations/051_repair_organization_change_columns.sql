-- Earlier migration numbers 027, 032 and 033 were reused by unrelated files.
-- Repair databases where the version was recorded before the structure DDL ran.
ALTER TABLE organization_change_requests
  ADD COLUMN IF NOT EXISTS new_name text,
  ADD COLUMN IF NOT EXISTS new_parent_id text REFERENCES organization_nodes(id),
  ADD COLUMN IF NOT EXISTS new_kind text CHECK (new_kind IN ('unit','position'));

ALTER TABLE organization_change_requests
  DROP CONSTRAINT IF EXISTS organization_change_requests_action_check;
ALTER TABLE organization_change_requests
  ADD CONSTRAINT organization_change_requests_action_check
  CHECK (action IN ('create','archive','restore','rename','move'));

DROP INDEX IF EXISTS organization_change_requests_pending_node_uq;
CREATE UNIQUE INDEX organization_change_requests_pending_node_uq
  ON organization_change_requests(node_id)
  WHERE status='pending_approval' AND action<>'create';
