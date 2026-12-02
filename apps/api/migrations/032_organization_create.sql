-- Allow HR to propose new departments and positions without bypassing director approval.
ALTER TABLE organization_change_requests
  ADD COLUMN IF NOT EXISTS new_kind text CHECK (new_kind IN ('unit','position'));

ALTER TABLE organization_change_requests
  DROP CONSTRAINT IF EXISTS organization_change_requests_action_check;
ALTER TABLE organization_change_requests
  ADD CONSTRAINT organization_change_requests_action_check
  CHECK (action IN ('create','archive','restore','rename','move'));

DROP INDEX IF EXISTS organization_change_requests_pending_node_uq;
CREATE UNIQUE INDEX organization_change_requests_pending_node_uq
  ON organization_change_requests(node_id)
  WHERE status = 'pending_approval' AND action <> 'create';
