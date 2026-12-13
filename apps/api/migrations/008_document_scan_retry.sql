ALTER TABLE employee_documents
  ADD COLUMN scan_attempts integer NOT NULL DEFAULT 0 CHECK (scan_attempts >= 0 AND scan_attempts <= 3),
  ADD COLUMN next_scan_at timestamptz;
UPDATE employee_documents SET scan_attempts=1,
  next_scan_at=CASE WHEN status='error' THEN now()+interval '1 minute' ELSE NULL END
  WHERE status IN ('error','clean','infected');
CREATE INDEX employee_documents_scan_due_idx ON employee_documents(next_scan_at)
  WHERE status='error' AND scan_attempts<3;

ALTER TABLE document_audit_events ALTER COLUMN actor_id DROP NOT NULL;

CREATE TABLE document_scan_alerts (
  document_id uuid PRIMARY KEY REFERENCES employee_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
