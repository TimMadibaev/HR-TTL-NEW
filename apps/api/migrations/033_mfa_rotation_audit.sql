ALTER TABLE auth_audit_events DROP CONSTRAINT IF EXISTS auth_audit_events_event_type_check;
ALTER TABLE auth_audit_events ADD CONSTRAINT auth_audit_events_event_type_check
  CHECK (event_type IN ('login_success', 'login_failure', 'logout', 'session_expired', 'admin_created',
    'hr_user_created', 'privileged_user_created', 'reauth_success', 'reauth_failure',
    'password_reset_local', 'mfa_rotated'));
