ALTER TABLE staffing_slots ADD COLUMN is_head boolean NOT NULL DEFAULT false;
ALTER TABLE staffing_change_requests ADD COLUMN is_head boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX staffing_slots_open_head_position_uq
  ON staffing_slots(position_id)
  WHERE status <> 'closed' AND is_head = true;

COMMENT ON COLUMN staffing_slots.is_head IS
  'The active occupant of this slot is the manager of the position branch; this is the only manager source.';

DROP TABLE approval_managers;
