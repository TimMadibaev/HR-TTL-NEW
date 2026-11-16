ALTER TABLE credential_print_jobs
  DROP CONSTRAINT IF EXISTS credential_print_jobs_status_check;

ALTER TABLE credential_print_jobs
  ADD CONSTRAINT credential_print_jobs_status_check CHECK (status IN (
    'queued','claimed','rendering','pdf_ready','failed','cancelled','operator_confirmed','operator_rejected'
  )),
  ADD COLUMN printed_copies smallint CHECK (printed_copies BETWEEN 1 AND 10),
  ADD COLUMN printer_name text,
  ADD COLUMN operator_notes text,
  ADD COLUMN confirmed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN confirmed_at timestamptz,
  ADD CONSTRAINT credential_print_jobs_operator_result_check CHECK (
    (status='operator_confirmed' AND printed_copies IS NOT NULL AND printer_name IS NOT NULL
      AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    OR (status='operator_rejected' AND operator_notes IS NOT NULL AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    OR status NOT IN ('operator_confirmed','operator_rejected')
  );

ALTER TABLE credential_audit_events
  DROP CONSTRAINT IF EXISTS credential_audit_events_event_type_check;

ALTER TABLE credential_audit_events
  ADD CONSTRAINT credential_audit_events_event_type_check CHECK (event_type IN (
    'card_drafted','card_published','card_revoked','job_queued','job_claimed','job_cancelled',
    'job_pdf_ready','job_failed','job_operator_confirmed','job_operator_rejected','job_pdf_expired'
  ));

CREATE INDEX credential_print_jobs_operator_queue_idx
  ON credential_print_jobs(created_at DESC,id DESC)
  WHERE status IN ('queued','claimed','rendering','pdf_ready');
