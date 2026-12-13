CREATE TABLE employee_documents (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id),
  document_type text NOT NULL CHECK (document_type IN ('contract','order','identity','other')),
  original_name text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size <= 20971520),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_name uuid NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending','clean','infected','error','archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  expires_on date,
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  scanned_at timestamptz,
  archived_at timestamptz,
  archived_by uuid REFERENCES users(id)
);
CREATE INDEX employee_documents_owner_idx ON employee_documents(employee_id,created_at DESC);

CREATE TABLE document_audit_events (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES employee_documents(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('uploaded','scan_clean','scan_infected','scan_error','downloaded','archived')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
