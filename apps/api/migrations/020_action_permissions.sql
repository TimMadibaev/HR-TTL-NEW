CREATE TABLE action_permissions (
  id uuid PRIMARY KEY,
  subject_type text NOT NULL CHECK (subject_type IN ('role','user')),
  subject_id text NOT NULL,
  capability text NOT NULL CHECK (capability IN (
    'employee_export.create','employee_export.list_own','employee_export.list_all',
    'employee_export.download_own','employee_export.download_all'
  )),
  effect text NOT NULL CHECK (effect IN ('allow','deny')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_type,subject_id,capability)
);
CREATE INDEX action_permissions_subject_idx ON action_permissions(subject_type,subject_id);

ALTER TABLE access_audit_events DROP CONSTRAINT IF EXISTS access_audit_events_event_type_check;
ALTER TABLE access_audit_events ADD CONSTRAINT access_audit_events_event_type_check CHECK (event_type IN (
  'policy_set','policy_deleted','manager_mapping_set','sensitive_viewed',
  'action_permission_set','action_permission_deleted'
));
