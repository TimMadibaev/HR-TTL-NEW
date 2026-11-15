ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('platform_admin', 'hr_specialist'));
ALTER TABLE auth_audit_events DROP CONSTRAINT IF EXISTS auth_audit_events_event_type_check;
ALTER TABLE auth_audit_events ADD CONSTRAINT auth_audit_events_event_type_check CHECK (event_type IN ('login_success', 'login_failure', 'logout', 'session_expired', 'admin_created', 'hr_user_created'));

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY,
  last_name text NOT NULL,
  first_name text NOT NULL,
  middle_name text,
  birth_date date NOT NULL,
  inn text UNIQUE,
  passport_series text,
  passport_number text,
  passport_key text UNIQUE,
  name_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('candidate', 'active', 'on_leave', 'suspended', 'terminated')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id),
  CHECK (length(trim(last_name)) > 0 AND length(trim(first_name)) > 0),
  CHECK ((passport_series IS NULL AND passport_number IS NULL AND passport_key IS NULL) OR
         (passport_series IS NOT NULL AND passport_number IS NOT NULL AND passport_key IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS employees_name_birth_idx ON employees (name_key, birth_date);

CREATE TABLE IF NOT EXISTS personnel_change_drafts (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL UNIQUE REFERENCES employees(id),
  type text NOT NULL CHECK (type = 'hire'),
  status text NOT NULL CHECK (status = 'draft'),
  basis text NOT NULL,
  confirmed_name_birth_match boolean NOT NULL DEFAULT false,
  snapshot_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id),
  draft_id uuid NOT NULL REFERENCES personnel_change_drafts(id),
  kind text NOT NULL CHECK (kind IN ('primary', 'secondary')),
  position_id text NOT NULL,
  position_name text NOT NULL,
  snapshot_version text NOT NULL,
  fte numeric(3,2) NOT NULL CHECK (fte > 0 AND fte <= 1),
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL CHECK (status = 'planned'),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS appointment_one_primary_per_draft ON appointments (draft_id) WHERE kind = 'primary';
