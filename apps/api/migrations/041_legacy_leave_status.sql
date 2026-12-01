UPDATE employees AS employee
SET status = 'on_leave'
FROM legacy_incomplete_employees AS incomplete
WHERE incomplete.employee_id = employee.id
  AND lower(trim(incomplete.source_employment_status)) IN ('absent', 'on_leave')
  AND employee.status = 'active';
