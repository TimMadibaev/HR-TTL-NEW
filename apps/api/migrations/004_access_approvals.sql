ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('platform_admin', 'hr_admin', 'hr_specialist', 'general_director', 'department_manager'));

ALTER TABLE sessions ADD COLUMN reauthenticated_at timestamptz;
CREATE TABLE reauth_failures (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reauth_failures_recent_idx ON reauth_failures (user_id, attempted_at DESC);
ALTER TABLE auth_audit_events DROP CONSTRAINT IF EXISTS auth_audit_events_event_type_check;
ALTER TABLE auth_audit_events ADD CONSTRAINT auth_audit_events_event_type_check
  CHECK (event_type IN ('login_success', 'login_failure', 'logout', 'session_expired', 'admin_created',
    'hr_user_created', 'privileged_user_created', 'reauth_success', 'reauth_failure'));

ALTER TABLE personnel_change_drafts DROP CONSTRAINT IF EXISTS personnel_change_drafts_status_check;
ALTER TABLE personnel_change_drafts ADD CONSTRAINT personnel_change_drafts_status_check
  CHECK (status IN ('draft', 'pending_approval', 'approved', 'applied', 'rejected'));
ALTER TABLE personnel_change_drafts
  ADD COLUMN submitted_at timestamptz,
  ADD COLUMN decided_at timestamptz,
  ADD COLUMN decided_by uuid REFERENCES users(id),
  ADD COLUMN rejection_reason text,
  ADD COLUMN order_number text,
  ADD COLUMN order_date date,
  ADD COLUMN applied_at timestamptz,
  ADD COLUMN effective_date date,
  ADD COLUMN effective_at timestamptz;
UPDATE personnel_change_drafts d SET effective_date=(
  SELECT a.effective_from FROM appointments a WHERE a.draft_id=d.id AND a.kind='primary' LIMIT 1);
UPDATE personnel_change_drafts SET effective_at=effective_date::timestamp AT TIME ZONE 'Asia/Dushanbe';
ALTER TABLE personnel_change_drafts ALTER COLUMN effective_date SET NOT NULL;
ALTER TABLE personnel_change_drafts ALTER COLUMN effective_at SET NOT NULL;

ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check CHECK (status IN ('planned', 'active', 'ended'));

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created', 'name_birth_match_confirmed', 'draft_submitted', 'manager_approved',
    'manager_rejected', 'director_approved', 'director_rejected', 'hire_applied', 'appointment_activated', 'appointment_ended'));

CREATE TABLE access_policies (
  id uuid PRIMARY KEY,
  subject_type text NOT NULL CHECK (subject_type IN ('role', 'user')),
  subject_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('work', 'personal', 'sensitive')),
  effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
  scope text NOT NULL CHECK (scope IN ('company', 'unit')),
  unit_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_type, subject_id, category, scope, unit_id),
  CHECK ((scope = 'company' AND unit_id = '') OR (scope = 'unit' AND unit_id <> ''))
);
CREATE INDEX access_policies_subject_idx ON access_policies (subject_type, subject_id);

CREATE TABLE approval_managers (
  node_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX approval_managers_user_idx ON approval_managers (user_id);

CREATE TABLE draft_manager_reviews (
  draft_id uuid NOT NULL REFERENCES personnel_change_drafts(id),
  user_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
  decided_at timestamptz,
  reason text,
  PRIMARY KEY (draft_id, user_id)
);

CREATE TABLE access_audit_events (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  event_type text NOT NULL CHECK (event_type IN ('policy_set', 'policy_deleted', 'manager_mapping_set', 'sensitive_viewed')),
  subject_id text,
  employee_id uuid REFERENCES employees(id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
