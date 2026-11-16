ALTER TABLE personnel_change_drafts
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_employee_id_key,
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_type_check;

ALTER TABLE personnel_change_drafts
  ADD COLUMN target_appointment_id uuid REFERENCES appointments(id),
  ADD CONSTRAINT personnel_change_drafts_type_check CHECK (type IN ('hire','end_secondary')),
  ADD CONSTRAINT personnel_change_drafts_target_check CHECK (
    (type='hire' AND target_appointment_id IS NULL) OR
    (type='end_secondary' AND target_appointment_id IS NOT NULL)
  );

CREATE UNIQUE INDEX personnel_change_drafts_one_open_secondary_end
  ON personnel_change_drafts(target_appointment_id)
  WHERE type='end_secondary' AND status IN ('draft','pending_approval','approved');

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created', 'name_birth_match_confirmed', 'draft_submitted', 'manager_approved',
    'manager_rejected', 'director_approved', 'director_rejected', 'hire_applied', 'secondary_end_applied',
    'appointment_activated', 'appointment_ended'));
