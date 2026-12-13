ALTER TABLE personnel_change_drafts
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_type_check,
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_target_check;

ALTER TABLE personnel_change_drafts
  ADD CONSTRAINT personnel_change_drafts_type_check CHECK (
    type IN ('hire','assign_primary','end_secondary','transfer_primary','terminate_employee','contract_create')
  ),
  ADD CONSTRAINT personnel_change_drafts_target_check CHECK (
    (type IN ('hire','assign_primary','terminate_employee','contract_create') AND target_appointment_id IS NULL) OR
    (type IN ('end_secondary','transfer_primary') AND target_appointment_id IS NOT NULL)
  );

CREATE UNIQUE INDEX personnel_change_drafts_one_open_primary_assignment
  ON personnel_change_drafts(employee_id)
  WHERE type='assign_primary' AND status IN ('draft','pending_approval','approved');

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created','name_birth_match_confirmed','draft_submitted','manager_approved',
    'manager_rejected','director_approved','director_rejected','hire_applied','primary_assignment_applied',
    'secondary_end_applied','primary_transfer_applied','employee_termination_applied','appointment_activated',
    'appointment_ended','appointment_cancelled','employee_access_revoked','contract_activated','contract_terminated'));
