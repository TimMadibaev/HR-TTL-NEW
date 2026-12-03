-- Keep the Tajik label attached to a proposed new position or department.
ALTER TABLE organization_change_requests
  ADD COLUMN IF NOT EXISTS new_name_tg text;
