CREATE TABLE legacy_import_runs (
  id uuid PRIMARY KEY,
  source_system text NOT NULL CHECK (source_system ~ '^[a-z0-9][a-z0-9._-]+$'),
  input_sha256 text NOT NULL CHECK (input_sha256 ~ '^[a-f0-9]{64}$'),
  mapping_sha256 text NOT NULL CHECK (mapping_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'dry_run'
    CHECK (status IN ('dry_run','pending_approval','approved','applying','applied','failed','rolled_back')),
  report jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  applied_at timestamptz,
  CHECK ((approved_by IS NULL AND approved_at IS NULL) OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  UNIQUE (source_system,input_sha256,mapping_sha256)
);

CREATE TABLE legacy_import_records (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES legacy_import_runs(id) ON DELETE RESTRICT,
  source_system text NOT NULL,
  source_key_lookup text NOT NULL CHECK (source_key_lookup ~ '^[a-f0-9]{64}$'),
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_system,source_key_lookup),
  UNIQUE (run_id,source_key_lookup)
);

CREATE INDEX legacy_import_records_employee_idx ON legacy_import_records(employee_id);
