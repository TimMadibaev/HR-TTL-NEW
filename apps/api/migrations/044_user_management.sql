ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE access_audit_events DROP CONSTRAINT IF EXISTS access_audit_events_event_type_check;
ALTER TABLE access_audit_events ADD CONSTRAINT access_audit_events_event_type_check
  CHECK (event_type IN (
    'policy_set', 'policy_deleted', 'manager_mapping_set', 'sensitive_viewed',
    'user_account_created', 'user_account_updated', 'user_password_reset', 'user_mfa_changed', 'user_status_changed'
  ));

CREATE INDEX IF NOT EXISTS users_active_role_idx ON users (active, role, display_name);
