ALTER TABLE employee_documents DROP CONSTRAINT IF EXISTS employee_documents_document_type_check;
ALTER TABLE employee_documents ADD CONSTRAINT employee_documents_document_type_check
  CHECK (document_type IN ('contract','order','identity','photo','other'));
ALTER TABLE employee_documents ADD CONSTRAINT employee_documents_photo_shape_check
  CHECK (document_type <> 'photo' OR
    (byte_size <= 5242880 AND mime_type IN ('image/jpeg','image/png')));

CREATE TABLE employee_photo_consent_events (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('grant','revoke')),
  basis text NOT NULL,
  evidence_document_id uuid REFERENCES employee_documents(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX employee_photo_consent_events_current_idx
  ON employee_photo_consent_events(employee_id,recorded_at DESC,id DESC);

ALTER TABLE credential_print_jobs
  ADD COLUMN photo_document_id uuid REFERENCES employee_documents(id) ON DELETE RESTRICT,
  ADD COLUMN photo_token_hash char(64),
  ADD COLUMN photo_expires_at timestamptz,
  ADD COLUMN photo_consumed_at timestamptz;

ALTER TABLE credential_print_jobs ADD CONSTRAINT credential_print_jobs_photo_token_pair_check
  CHECK ((photo_token_hash IS NULL AND photo_expires_at IS NULL)
    OR (photo_token_hash IS NOT NULL AND photo_expires_at IS NOT NULL));

ALTER TABLE credential_audit_events DROP CONSTRAINT IF EXISTS credential_audit_events_event_type_check;
ALTER TABLE credential_audit_events ADD CONSTRAINT credential_audit_events_event_type_check CHECK (event_type IN (
  'card_drafted','card_published','card_revoked','photo_consent_granted','photo_consent_revoked','photo_downloaded',
  'job_queued','job_claimed','job_rendering','job_cancelled','job_pdf_ready','job_failed',
  'job_operator_confirmed','job_operator_rejected','job_pdf_expired'
));
