CREATE TABLE api_rate_limit_buckets (
  key_hash char(64) NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (key_hash, window_start)
);

CREATE INDEX api_rate_limit_buckets_window_idx ON api_rate_limit_buckets(window_start);

CREATE TABLE api_rate_limit_audit_events (
  id bigserial PRIMARY KEY,
  key_hash char(64) NOT NULL,
  session_hash char(64),
  ip text NOT NULL,
  method text NOT NULL,
  route text NOT NULL,
  request_limit integer NOT NULL CHECK (request_limit > 0),
  window_seconds integer NOT NULL CHECK (window_seconds > 0),
  observed_count integer NOT NULL CHECK (observed_count > request_limit),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX api_rate_limit_audit_recent_idx ON api_rate_limit_audit_events(created_at DESC);
