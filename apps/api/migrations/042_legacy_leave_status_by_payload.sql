UPDATE employees AS employee
SET status = 'on_leave'
FROM legacy_incomplete_employees AS incomplete
WHERE incomplete.employee_id = employee.id
  AND incomplete.source_payload_sha256 =
    '93f264a5d2e9f756446981a104bac4637928d5ad6444f1ae874ae594f5d7a06b'
  AND employee.status = 'active';
