ALTER TABLE legacy_import_runs
  ADD COLUMN restore_point_reference text,
  ADD COLUMN failure_reason text,
  ADD COLUMN failed_at timestamptz;

ALTER TABLE legacy_import_runs ADD CONSTRAINT legacy_import_runs_application_details_check CHECK (
  (status='failed' AND failure_reason IS NOT NULL AND failed_at IS NOT NULL)
  OR (status<>'failed' AND failure_reason IS NULL AND failed_at IS NULL)
);

ALTER TABLE legacy_import_audit_events DROP CONSTRAINT legacy_import_audit_events_event_type_check;
ALTER TABLE legacy_import_audit_events ADD CONSTRAINT legacy_import_audit_events_event_type_check
  CHECK (event_type IN ('registered','approved','rejected','application_started','applied','failed'));
