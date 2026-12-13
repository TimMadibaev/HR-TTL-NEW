CREATE TABLE integration_clients (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$'),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 2 AND 160),
  token_hash char(64) NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY[
    'employees.read','employees.fields.work','employees.fields.personal','employees.fields.sensitive'
  ]::text[]),
  allowed_unit_ids text[] NOT NULL CHECK (cardinality(allowed_unit_ids) > 0),
  active boolean NOT NULL DEFAULT true,
  token_expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE integration_audit_events (
  id bigserial PRIMARY KEY,
  client_id text REFERENCES integration_clients(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('request_completed','request_denied','authentication_denied')),
  route text NOT NULL,
  requested_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  result_count integer CHECK (result_count IS NULL OR result_count >= 0),
  cursor_supplied boolean NOT NULL DEFAULT false,
  reason_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX integration_audit_events_client_idx ON integration_audit_events(client_id,created_at DESC);
