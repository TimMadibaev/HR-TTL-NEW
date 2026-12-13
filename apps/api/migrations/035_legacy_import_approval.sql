ALTER TABLE legacy_import_runs
  ADD COLUMN report_sha256 text CHECK (report_sha256 ~ '^[a-f0-9]{64}$'),
  ADD COLUMN rejection_reason text,
  ADD COLUMN order_number text,
  ADD COLUMN order_date date;

ALTER TABLE legacy_import_runs DROP CONSTRAINT legacy_import_runs_status_check;
ALTER TABLE legacy_import_runs ADD CONSTRAINT legacy_import_runs_status_check
  CHECK (status IN ('dry_run','pending_approval','approved','rejected','applying','applied','failed','rolled_back'));
ALTER TABLE legacy_import_runs ADD CONSTRAINT legacy_import_runs_decision_check CHECK (
  (status IN ('approved','applying','applied','failed','rolled_back')
    AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND order_number IS NOT NULL AND order_date IS NOT NULL)
  OR (status='rejected' AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND rejection_reason IS NOT NULL)
  OR status IN ('dry_run','pending_approval')
);

CREATE TABLE legacy_import_audit_events (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES legacy_import_runs(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('registered','approved','rejected','application_started','applied','failed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  chain_sequence bigint NOT NULL,
  previous_hash bytea NOT NULL CHECK (octet_length(previous_hash)=32),
  record_hash bytea NOT NULL CHECK (octet_length(record_hash)=32)
);
CREATE INDEX legacy_import_audit_run_idx ON legacy_import_audit_events(run_id,created_at,id);
CREATE UNIQUE INDEX audit_chain_legacy_import_audit_events_sequence_uq ON legacy_import_audit_events(chain_sequence);
CREATE TRIGGER audit_chain_before_insert BEFORE INSERT ON legacy_import_audit_events
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_before_insert();
CREATE TRIGGER audit_chain_after_insert AFTER INSERT ON legacy_import_audit_events
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_after_insert();
