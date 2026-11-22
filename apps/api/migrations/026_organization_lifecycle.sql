CREATE TABLE organization_nodes (
  id text PRIMARY KEY,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('unit','position')),
  parent_id text REFERENCES organization_nodes(id),
  snapshot_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_change_requests (
  id uuid PRIMARY KEY,
  node_id text NOT NULL REFERENCES organization_nodes(id),
  action text NOT NULL CHECK (action IN ('archive','restore')),
  expected_version integer NOT NULL,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','approved','applied','rejected','conflicted')),
  effective_date date NOT NULL,
  basis text NOT NULL,
  idempotency_key text NOT NULL,
  request_fingerprint text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  rejection_reason text,
  conflict_reason text,
  order_number text,
  order_date date,
  UNIQUE (created_by,idempotency_key)
);

CREATE UNIQUE INDEX organization_change_requests_pending_node_uq
  ON organization_change_requests(node_id)
  WHERE status = 'pending_approval';

CREATE TABLE organization_node_versions (
  id uuid PRIMARY KEY,
  node_id text NOT NULL REFERENCES organization_nodes(id),
  parent_id text REFERENCES organization_nodes(id),
  status text NOT NULL CHECK (status IN ('active','reorganized','archived')),
  effective_from date NOT NULL,
  effective_to date,
  version integer NOT NULL CHECK (version > 0),
  created_by uuid REFERENCES users(id),
  source_request_id uuid UNIQUE REFERENCES organization_change_requests(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (node_id,effective_from),
  UNIQUE (node_id,version)
);

CREATE INDEX organization_node_versions_effective_idx
  ON organization_node_versions(node_id,effective_from,effective_to);

CREATE TABLE organization_audit_events (
  id bigserial PRIMARY KEY,
  request_id uuid REFERENCES organization_change_requests(id),
  node_id text NOT NULL REFERENCES organization_nodes(id),
  actor_id uuid REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('request_created','approved','rejected','applied','conflicted')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX organization_audit_events_node_idx
  ON organization_audit_events(node_id,created_at DESC);
