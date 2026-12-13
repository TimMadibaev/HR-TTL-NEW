UPDATE employees AS employee
SET status = CASE lower(trim(incomplete.source_employment_status))
  WHEN 'fired' THEN 'terminated'
  WHEN 'absent' THEN 'on_leave'
  WHEN 'on_leave' THEN 'on_leave'
  WHEN 'suspended' THEN 'suspended'
  ELSE 'active'
END
FROM legacy_incomplete_employees AS incomplete
WHERE incomplete.employee_id=employee.id
  AND incomplete.completed_at IS NULL
  AND employee.status='incomplete';
