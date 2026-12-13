ALTER TABLE personnel_change_drafts
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_type_check,
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_target_check;

ALTER TABLE personnel_change_drafts
  ADD CONSTRAINT personnel_change_drafts_type_check CHECK (type IN ('hire','end_secondary','transfer_primary')),
  ADD CONSTRAINT personnel_change_drafts_target_check CHECK (
    (type='hire' AND target_appointment_id IS NULL) OR
    (type IN ('end_secondary','transfer_primary') AND target_appointment_id IS NOT NULL)
  );

ALTER TABLE personnel_change_drafts
  ALTER CONSTRAINT personnel_change_drafts_target_appointment_id_fkey DEFERRABLE INITIALLY IMMEDIATE;

CREATE UNIQUE INDEX personnel_change_drafts_one_open_primary_transfer
  ON personnel_change_drafts(target_appointment_id)
  WHERE type='transfer_primary' AND status IN ('draft','pending_approval','approved');

ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check
  CHECK (status IN ('planned','active','ended','cancelled'));

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created', 'name_birth_match_confirmed', 'draft_submitted', 'manager_approved',
    'manager_rejected', 'director_approved', 'director_rejected', 'hire_applied', 'secondary_end_applied',
    'primary_transfer_applied', 'appointment_activated', 'appointment_ended', 'appointment_cancelled'));
