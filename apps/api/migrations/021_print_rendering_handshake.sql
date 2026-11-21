ALTER TABLE credential_audit_events
  DROP CONSTRAINT IF EXISTS credential_audit_events_event_type_check;

ALTER TABLE credential_audit_events
  ADD CONSTRAINT credential_audit_events_event_type_check CHECK (event_type IN (
    'card_drafted','card_published','card_revoked','job_queued','job_claimed','job_rendering','job_cancelled',
    'job_pdf_ready','job_failed','job_operator_confirmed','job_operator_rejected','job_pdf_expired'
  ));
