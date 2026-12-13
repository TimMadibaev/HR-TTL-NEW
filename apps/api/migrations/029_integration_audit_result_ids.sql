ALTER TABLE integration_audit_events
  ADD COLUMN result_employee_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[];
