CREATE TABLE employee_export_jobs (
  id uuid PRIMARY KEY,
  created_by uuid NOT NULL REFERENCES users(id),
  idempotency_key text NOT NULL,
  request_fingerprint char(64) NOT NULL,
  format text NOT NULL DEFAULT 'csv' CHECK (format='csv'),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','ready','failed','expired')),
  filters jsonb NOT NULL,
  requested_fields text[] NOT NULL DEFAULT ARRAY['full_name','status','primary_position','total_fte','secondary_count'],
  artifact_path text,
  artifact_sha256 char(64),
  byte_size bigint NOT NULL DEFAULT 0 CHECK (byte_size>=0),
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count>=0),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts>=0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by,idempotency_key)
);
CREATE INDEX employee_export_jobs_queue_idx ON employee_export_jobs(next_attempt_at,id)
  WHERE status='queued';
CREATE INDEX employee_export_jobs_owner_idx ON employee_export_jobs(created_by,created_at DESC);

CREATE TABLE employee_export_job_items (
  job_id uuid NOT NULL REFERENCES employee_export_jobs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES employees(id),
  position_ids text[] NOT NULL,
  PRIMARY KEY (job_id,employee_id)
);

CREATE TABLE outbox_messages (
  id uuid PRIMARY KEY,
  type text NOT NULL CHECK (type='employee_export_requested'),
  aggregate_id uuid NOT NULL REFERENCES employee_export_jobs(id) ON DELETE CASCADE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts>=0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type,aggregate_id)
);
CREATE INDEX outbox_messages_pending_idx ON outbox_messages(next_attempt_at,id) WHERE status='pending';

CREATE TABLE export_audit_events (
  id bigserial PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES employee_export_jobs(id),
  actor_id uuid REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN (
    'created','started','ready','downloaded','failed','expired','access_denied','integrity_failed'
  )),
  reason text,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX export_audit_events_job_idx ON export_audit_events(job_id,created_at,id);
