ALTER TABLE employees ALTER COLUMN birth_date DROP NOT NULL;
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_status_check;
ALTER TABLE employees ADD CONSTRAINT employees_status_check
  CHECK (status IN ('incomplete','candidate','active','on_leave','suspended','terminated'));

CREATE TABLE IF NOT EXISTS legacy_incomplete_employees (
  employee_id uuid PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  source_system text NOT NULL,
  source_key_lookup char(64) NOT NULL UNIQUE,
  source_department_name text,
  source_position_name text,
  source_photo_path text,
  source_hire_date date,
  source_employment_status text,
  missing_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  source_payload_sha256 char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS legacy_incomplete_status_idx
  ON legacy_incomplete_employees (completed_at,created_at DESC);
