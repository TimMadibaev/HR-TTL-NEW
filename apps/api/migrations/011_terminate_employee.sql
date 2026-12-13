ALTER TABLE personnel_change_drafts
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_type_check,
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_target_check;

ALTER TABLE personnel_change_drafts
  ADD CONSTRAINT personnel_change_drafts_type_check CHECK (
    type IN ('hire','end_secondary','transfer_primary','terminate_employee')
  ),
  ADD CONSTRAINT personnel_change_drafts_target_check CHECK (
    (type IN ('hire','terminate_employee') AND target_appointment_id IS NULL) OR
    (type IN ('end_secondary','transfer_primary') AND target_appointment_id IS NOT NULL)
  );

CREATE UNIQUE INDEX personnel_change_drafts_one_open_termination
  ON personnel_change_drafts(employee_id)
  WHERE type='terminate_employee' AND status IN ('draft','pending_approval','approved');

CREATE TABLE personnel_change_draft_appointments (
  draft_id uuid NOT NULL REFERENCES personnel_change_drafts(id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  PRIMARY KEY (draft_id,appointment_id)
);

ALTER TABLE users ADD COLUMN employee_id uuid REFERENCES employees(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX users_employee_id_unique ON users(employee_id) WHERE employee_id IS NOT NULL;

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created', 'name_birth_match_confirmed', 'draft_submitted', 'manager_approved',
    'manager_rejected', 'director_approved', 'director_rejected', 'hire_applied', 'secondary_end_applied',
    'primary_transfer_applied', 'employee_termination_applied', 'appointment_activated', 'appointment_ended',
    'appointment_cancelled', 'employee_access_revoked'));
