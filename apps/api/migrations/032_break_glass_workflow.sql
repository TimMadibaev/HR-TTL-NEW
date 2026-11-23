CREATE TABLE break_glass_requests (
  id uuid PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('vps_shell','database_readonly','container_diagnostics','key_recovery')),
  target text NOT NULL CHECK (length(target) BETWEEN 3 AND 160),
  reason text NOT NULL CHECK (length(reason) BETWEEN 20 AND 2000),
  ticket_reference text NOT NULL CHECK (ticket_reference ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$'),
  requested_minutes smallint NOT NULL CHECK (requested_minutes IN (15,30,45,60)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','active','denied','expired','closed')),
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  decision_reason text,
  approved_minutes smallint CHECK (approved_minutes IN (15,30,45,60)),
  approved_until timestamptz,
  activated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  activated_at timestamptz,
  emergency_account_reference text CHECK (emergency_account_reference IS NULL OR
    emergency_account_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:@/-]{2,119}$'),
  closed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  closed_at timestamptz,
  closure_summary text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('approved','active','expired','closed') AND decided_by IS NOT NULL AND decided_at IS NOT NULL
      AND approved_minutes IS NOT NULL AND approved_until IS NOT NULL)
    OR status IN ('pending','denied')),
  CHECK ((status='denied' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL)
    OR status<>'denied'),
  CHECK ((status IN ('active','closed') AND activated_by IS NOT NULL AND activated_at IS NOT NULL
      AND emergency_account_reference IS NOT NULL) OR status NOT IN ('active','closed')),
  CHECK ((status='closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL AND closure_summary IS NOT NULL)
    OR status<>'closed'),
  CHECK (approved_minutes IS NULL OR approved_minutes<=requested_minutes)
);
CREATE INDEX break_glass_requests_status_idx ON break_glass_requests(status,created_at DESC);
CREATE UNIQUE INDEX break_glass_requests_one_open_target_uq ON break_glass_requests(scope,target)
  WHERE status IN ('pending','approved','active');

CREATE TABLE break_glass_audit_events (
  id bigserial PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES break_glass_requests(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('requested','approved','denied','activated','expired','closed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip text,
  user_agent text,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  chain_sequence bigint NOT NULL,
  previous_hash bytea NOT NULL CHECK (octet_length(previous_hash)=32),
  record_hash bytea NOT NULL CHECK (octet_length(record_hash)=32)
);
CREATE INDEX break_glass_audit_request_idx ON break_glass_audit_events(request_id,created_at,id);
CREATE UNIQUE INDEX audit_chain_break_glass_audit_events_sequence_uq ON break_glass_audit_events(chain_sequence);
CREATE TRIGGER audit_chain_before_insert BEFORE INSERT ON break_glass_audit_events
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_before_insert();
CREATE TRIGGER audit_chain_after_insert AFTER INSERT ON break_glass_audit_events
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_after_insert();
