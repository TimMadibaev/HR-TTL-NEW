ALTER TABLE action_permissions DROP CONSTRAINT IF EXISTS action_permissions_capability_check;
ALTER TABLE action_permissions ADD CONSTRAINT action_permissions_capability_check CHECK (capability IN (
  'employee_export.create','employee_export.list_own','employee_export.list_all',
  'employee_export.download_own','employee_export.download_all',
  'employee_profile.update','employee_documents.manage'
));
