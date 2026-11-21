CREATE TABLE operational_incidents (
  id bigserial PRIMARY KEY,
  incident_key text NOT NULL UNIQUE,
  source_type text NOT NULL CHECK (source_type IN ('personnel_application','outbox_publish','employee_export')),
  source_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  severity text NOT NULL CHECK (severity IN ('error','critical')),
  title text NOT NULL,
  summary text NOT NULL,
  error_code text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count>0),
  retry_mode text NOT NULL CHECK (retry_mode IN ('automatic','manual')),
  next_retry_at timestamptz,
  first_occurred_at timestamptz NOT NULL DEFAULT now(),
  last_occurred_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operational_incidents_status_idx ON operational_incidents(status,last_occurred_at DESC,id DESC);

CREATE TABLE operational_incident_events (
  id bigserial PRIMARY KEY,
  incident_id bigint NOT NULL REFERENCES operational_incidents(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('opened','recurred','retry_requested','resolved')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operational_incident_events_incident_idx ON operational_incident_events(incident_id,created_at,id);

ALTER TABLE outbox_messages ADD COLUMN retry_generation integer NOT NULL DEFAULT 0 CHECK (retry_generation>=0);
