ALTER TABLE personnel_change_drafts
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_type_check,
  DROP CONSTRAINT IF EXISTS personnel_change_drafts_target_check;

ALTER TABLE personnel_change_drafts
  ADD CONSTRAINT personnel_change_drafts_type_check CHECK (
    type IN ('hire','end_secondary','transfer_primary','terminate_employee','contract_create')
  ),
  ADD CONSTRAINT personnel_change_drafts_target_check CHECK (
    (type IN ('hire','terminate_employee','contract_create') AND target_appointment_id IS NULL) OR
    (type IN ('end_secondary','transfer_primary') AND target_appointment_id IS NOT NULL)
  );

CREATE UNIQUE INDEX personnel_change_drafts_one_open_contract
  ON personnel_change_drafts(employee_id)
  WHERE type='contract_create' AND status IN ('draft','pending_approval','approved');

CREATE TABLE personnel_change_draft_contracts (
  draft_id uuid PRIMARY KEY REFERENCES personnel_change_drafts(id) ON DELETE CASCADE,
  contract_id uuid NOT NULL UNIQUE,
  number text NOT NULL,
  type text NOT NULL CHECK (type IN ('permanent','fixed_term')),
  signed_at date NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  probation_until date,
  basis_document_id uuid REFERENCES employee_documents(id) ON DELETE RESTRICT,
  CHECK ((type='fixed_term' AND effective_to IS NOT NULL) OR (type='permanent' AND effective_to IS NULL)),
  CHECK (effective_to IS NULL OR effective_to>=effective_from),
  CHECK (probation_until IS NULL OR probation_until>=effective_from),
  CHECK (probation_until IS NULL OR effective_to IS NULL OR probation_until<=effective_to)
);

CREATE TABLE contracts (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  number text NOT NULL,
  type text NOT NULL CHECK (type IN ('permanent','fixed_term')),
  signed_at date NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  probation_until date,
  status text NOT NULL CHECK (status IN ('draft','active','ended','terminated')),
  basis_document_id uuid REFERENCES employee_documents(id) ON DELETE RESTRICT,
  source_draft_id uuid NOT NULL UNIQUE REFERENCES personnel_change_drafts(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((type='fixed_term' AND effective_to IS NOT NULL) OR (type='permanent' AND effective_to IS NULL OR status IN ('ended','terminated'))),
  CHECK (effective_to IS NULL OR effective_to>=effective_from),
  CHECK (probation_until IS NULL OR probation_until>=effective_from),
  CHECK (probation_until IS NULL OR effective_to IS NULL OR probation_until<=effective_to)
);
CREATE UNIQUE INDEX contracts_number_unique ON contracts(lower(number));
CREATE UNIQUE INDEX contracts_one_active_employee ON contracts(employee_id) WHERE status='active';
CREATE INDEX contracts_employee_history_idx ON contracts(employee_id,effective_from DESC,id);

CREATE TABLE employee_id_cards (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  employee_code text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','published','expired','revoked')),
  issue_date date NOT NULL,
  valid_until date NOT NULL,
  full_name_ru text NOT NULL,
  full_name_tg text NOT NULL,
  position_ru text NOT NULL,
  position_tg text NOT NULL,
  department_ru text NOT NULL,
  department_tg text NOT NULL,
  public_token_hash char(64),
  public_token_ciphertext text,
  published_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until>=issue_date),
  CHECK ((status='draft' AND public_token_hash IS NULL AND public_token_ciphertext IS NULL)
    OR (status IN ('published','expired') AND public_token_hash IS NOT NULL AND public_token_ciphertext IS NOT NULL)
    OR (status='revoked' AND ((public_token_hash IS NULL AND public_token_ciphertext IS NULL)
      OR (public_token_hash IS NOT NULL AND public_token_ciphertext IS NOT NULL))))
);
CREATE INDEX employee_id_cards_code_idx ON employee_id_cards(lower(employee_code));
CREATE UNIQUE INDEX employee_id_cards_token_unique ON employee_id_cards(public_token_hash) WHERE public_token_hash IS NOT NULL;
CREATE UNIQUE INDEX employee_id_cards_one_published ON employee_id_cards(employee_id) WHERE status='published';
CREATE INDEX employee_id_cards_employee_idx ON employee_id_cards(employee_id,created_at DESC);

CREATE TABLE credential_templates (
  id text PRIMARY KEY,
  sha256 char(64) NOT NULL,
  version text NOT NULL,
  pdf_preset text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','approved','retired')),
  approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status='approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL) OR status<>'approved')
);

CREATE TABLE print_agents (
  id text PRIMARY KEY,
  token_hash char(64) NOT NULL UNIQUE,
  certificate_fingerprint char(64) NOT NULL UNIQUE,
  scopes text[] NOT NULL,
  active boolean NOT NULL DEFAULT true,
  token_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE credential_print_jobs (
  id uuid PRIMARY KEY,
  card_id uuid NOT NULL REFERENCES employee_id_cards(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  template_id text NOT NULL REFERENCES credential_templates(id) ON DELETE RESTRICT,
  template_sha256 char(64) NOT NULL,
  idempotency_key text NOT NULL,
  copies smallint NOT NULL CHECK (copies BETWEEN 1 AND 10),
  fields_snapshot jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','claimed','rendering','pdf_ready','failed','cancelled','operator_confirmed')),
  claimed_by text REFERENCES print_agents(id) ON DELETE RESTRICT,
  claimed_at timestamptz,
  agent_version text,
  pdf_sha256 char(64),
  pdf_bytes integer,
  pdf_path text,
  pdf_expires_at timestamptz,
  error_code text,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by,idempotency_key)
);
CREATE INDEX credential_print_jobs_queue_idx ON credential_print_jobs(status,created_at,id);
CREATE INDEX credential_print_jobs_card_idx ON credential_print_jobs(card_id,created_at DESC);
CREATE UNIQUE INDEX credential_print_jobs_one_active_per_agent ON credential_print_jobs(claimed_by)
  WHERE status IN ('claimed','rendering');

CREATE TABLE credential_audit_events (
  id bigserial PRIMARY KEY,
  card_id uuid REFERENCES employee_id_cards(id) ON DELETE SET NULL,
  job_id uuid REFERENCES credential_print_jobs(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  agent_id text REFERENCES print_agents(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'card_drafted','card_published','card_revoked','job_queued','job_claimed','job_cancelled',
    'job_pdf_ready','job_failed','job_operator_confirmed'
  )),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE personnel_audit_events DROP CONSTRAINT IF EXISTS personnel_audit_events_event_type_check;
ALTER TABLE personnel_audit_events ADD CONSTRAINT personnel_audit_events_event_type_check
  CHECK (event_type IN ('draft_created','name_birth_match_confirmed','draft_submitted','manager_approved',
    'manager_rejected','director_approved','director_rejected','hire_applied','secondary_end_applied',
    'primary_transfer_applied','employee_termination_applied','appointment_activated','appointment_ended',
    'appointment_cancelled','employee_access_revoked','contract_activated','contract_terminated'));
