CREATE TABLE staffing_slots (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  position_id text NOT NULL,
  position_name text NOT NULL,
  snapshot_version text NOT NULL,
  planned_fte numeric(4,2) NOT NULL CHECK (planned_fte > 0 AND planned_fte <= 1),
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL CHECK (status IN ('active','frozen','closed')) DEFAULT 'active',
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX staffing_slots_position_idx ON staffing_slots(position_id,status);

CREATE TABLE staffing_audit_events (
  id bigserial PRIMARY KEY,
  slot_id uuid NOT NULL REFERENCES staffing_slots(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('slot_created')),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
