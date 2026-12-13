CREATE TABLE IF NOT EXISTS employee_profiles (
  employee_id uuid PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  last_name_tg text,
  first_name_tg text,
  middle_name_tg text,
  position_name_tg text,
  phone_office text,
  phone_short text,
  work_email text,
  work_city text,
  work_office text,
  contract_until date,
  badge_issue_date date,
  badge_valid_until date,
  birth_place_ciphertext text,
  phone_mobile_ciphertext text,
  phone_mobile2_ciphertext text,
  telegram_ciphertext text,
  address_ciphertext text,
  sin_ciphertext text,
  children_ciphertext text,
  driver_license_ciphertext text,
  marital_status text,
  military_duty boolean,
  source_system text,
  source_payload_sha256 char(64),
  source_updated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id),
  CHECK (badge_valid_until IS NULL OR badge_issue_date IS NULL OR badge_valid_until >= badge_issue_date)
);

CREATE TABLE IF NOT EXISTS employee_profile_audit_events (
  id bigserial PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('legacy_enriched','profile_updated')),
  changed_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  source_system text,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_profile_audit_employee_idx
  ON employee_profile_audit_events(employee_id,created_at DESC,id DESC);
