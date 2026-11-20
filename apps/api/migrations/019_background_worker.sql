CREATE TABLE worker_heartbeats (
  worker_name text PRIMARY KEY,
  worker_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('ready','degraded','stopping')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE outbox_messages ADD COLUMN locked_by text;
ALTER TABLE outbox_messages ADD COLUMN locked_at timestamptz;
