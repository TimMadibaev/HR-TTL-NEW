-- Migration 027 was reused by another feature in some databases. The
-- organization audit constraint can therefore still reject rename/move events.
ALTER TABLE organization_audit_events
  DROP CONSTRAINT IF EXISTS organization_audit_events_event_type_check;

ALTER TABLE organization_audit_events
  ADD CONSTRAINT organization_audit_events_event_type_check
  CHECK (event_type IN ('request_created','approved','rejected','conflicted','applied','renamed','moved'));
