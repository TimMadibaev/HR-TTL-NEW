ALTER TABLE staffing_slots DROP CONSTRAINT IF EXISTS staffing_slots_code_key;
ALTER TABLE staffing_slots ADD COLUMN replaces_slot_id uuid REFERENCES staffing_slots(id);
ALTER TABLE staffing_slots ADD COLUMN version integer NOT NULL DEFAULT 1;
ALTER TABLE staffing_slots ADD COLUMN approved_by uuid REFERENCES users(id);
CREATE UNIQUE INDEX staffing_slots_open_code_uq ON staffing_slots(code) WHERE status <> 'closed';

CREATE TABLE staffing_change_requests (
  id uuid PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('create','update','close')),
  target_slot_id uuid REFERENCES staffing_slots(id),
  proposed_slot_id uuid,
  expected_slot_version integer,
  status text NOT NULL CHECK (status IN ('pending_approval','approved','applied','rejected','conflicted')) DEFAULT 'pending_approval',
  code text NOT NULL,
  position_id text NOT NULL,
  position_name text NOT NULL,
  planned_fte numeric(4,2) NOT NULL CHECK (planned_fte > 0 AND planned_fte <= 1),
  effective_date date NOT NULL,
  notes text,
  basis text NOT NULL,
  idempotency_key text NOT NULL,
  request_fingerprint char(64) NOT NULL,
  snapshot_version text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  rejection_reason text,
  conflict_reason text,
  order_number text,
  order_date date,
  applied_at timestamptz,
  UNIQUE (created_by,idempotency_key),
  CHECK ((action='create' AND target_slot_id IS NULL AND proposed_slot_id IS NOT NULL AND expected_slot_version IS NULL)
    OR (action IN ('update','close') AND target_slot_id IS NOT NULL AND proposed_slot_id IS NOT NULL
      AND expected_slot_version IS NOT NULL))
);
CREATE INDEX staffing_change_requests_status_date_idx ON staffing_change_requests(status,effective_date);
CREATE UNIQUE INDEX staffing_change_requests_target_open_uq ON staffing_change_requests(target_slot_id)
  WHERE status IN ('pending_approval','approved');
CREATE UNIQUE INDEX staffing_change_requests_create_code_open_uq ON staffing_change_requests(code)
  WHERE action='create' AND status IN ('pending_approval','approved');

ALTER TABLE staffing_slots ADD COLUMN source_request_id uuid UNIQUE REFERENCES staffing_change_requests(id);
ALTER TABLE appointments ADD COLUMN staffing_slot_id uuid REFERENCES staffing_slots(id);
CREATE INDEX appointments_staffing_slot_idx ON appointments(staffing_slot_id,status);

ALTER TABLE staffing_audit_events ALTER COLUMN slot_id DROP NOT NULL;
ALTER TABLE staffing_audit_events ADD COLUMN request_id uuid REFERENCES staffing_change_requests(id);
ALTER TABLE staffing_audit_events DROP CONSTRAINT staffing_audit_events_event_type_check;
ALTER TABLE staffing_audit_events ADD CONSTRAINT staffing_audit_events_event_type_check CHECK (event_type IN (
  'slot_created','slot_updated','slot_closed','request_created','director_approved','director_rejected','change_conflict'
));
ALTER TABLE staffing_audit_events ADD CONSTRAINT staffing_audit_events_subject_check
  CHECK (slot_id IS NOT NULL OR request_id IS NOT NULL);
