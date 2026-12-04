CREATE TABLE admin_approval_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO admin_approval_policy (id, enabled) VALUES (true, false);

CREATE TABLE admin_approval_policy_events (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  previous_enabled boolean NOT NULL,
  enabled boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE staffing_audit_events DROP CONSTRAINT staffing_audit_events_event_type_check;
ALTER TABLE staffing_audit_events ADD CONSTRAINT staffing_audit_events_event_type_check CHECK (event_type IN (
  'slot_created','slot_updated','slot_closed','request_created','director_approved','director_rejected',
  'admin_approved','admin_rejected','change_conflict'
));

ALTER TABLE personnel_audit_events DROP CONSTRAINT personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check CHECK (event_type IN (
  'draft_created','name_birth_match_confirmed','draft_submitted','manager_approved','manager_rejected',
  'director_approved','director_rejected','admin_approved','admin_rejected','hire_applied',
  'primary_assignment_applied','secondary_end_applied','primary_transfer_applied',
  'employee_termination_applied','appointment_activated','appointment_ended','appointment_cancelled',
  'employee_access_revoked','contract_activated','contract_terminated'
));
