CREATE TABLE appointment_state_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  recorded_by_draft_id uuid,
  operation text NOT NULL CHECK (operation IN ('baseline','insert','update')),
  kind text NOT NULL CHECK (kind IN ('primary','secondary')),
  position_id text NOT NULL,
  position_name text NOT NULL,
  snapshot_version text NOT NULL,
  fte numeric(3,2) NOT NULL CHECK (fte > 0 AND fte <= 1),
  effective_from date NOT NULL,
  effective_to date,
  status text NOT NULL CHECK (status IN ('planned','active','ended','cancelled')),
  staffing_slot_id uuid,
  appointment_created_at timestamptz NOT NULL,
  appointment_created_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX appointment_state_events_employee_recorded_idx
  ON appointment_state_events(employee_id,recorded_at DESC,event_id DESC);
CREATE INDEX appointment_state_events_appointment_recorded_idx
  ON appointment_state_events(appointment_id,recorded_at DESC,event_id DESC);

INSERT INTO appointment_state_events (
  appointment_id,employee_id,recorded_by_draft_id,operation,kind,position_id,position_name,
  snapshot_version,fte,effective_from,effective_to,status,staffing_slot_id,
  appointment_created_at,appointment_created_by,recorded_at
)
SELECT id,employee_id,draft_id,'baseline',kind,position_id,position_name,snapshot_version,fte,
  effective_from,effective_to,status,staffing_slot_id,created_at,created_by,clock_timestamp()
FROM appointments;

CREATE FUNCTION record_appointment_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  change_draft text;
BEGIN
  change_draft := nullif(current_setting('ttl.change_draft_id',true),'');
  INSERT INTO appointment_state_events (
    appointment_id,employee_id,recorded_by_draft_id,operation,kind,position_id,position_name,
    snapshot_version,fte,effective_from,effective_to,status,staffing_slot_id,
    appointment_created_at,appointment_created_by
  ) VALUES (
    NEW.id,NEW.employee_id,coalesce(change_draft::uuid,NEW.draft_id),lower(TG_OP),NEW.kind,
    NEW.position_id,NEW.position_name,NEW.snapshot_version,NEW.fte,NEW.effective_from,
    NEW.effective_to,NEW.status,NEW.staffing_slot_id,NEW.created_at,NEW.created_by
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER appointments_recorded_history_insert
  AFTER INSERT ON appointments
  FOR EACH ROW EXECUTE FUNCTION record_appointment_state();

CREATE TRIGGER appointments_recorded_history_update
  AFTER UPDATE OF employee_id,kind,position_id,position_name,snapshot_version,fte,effective_from,
    effective_to,status,staffing_slot_id ON appointments
  FOR EACH ROW
  WHEN (OLD.* IS DISTINCT FROM NEW.*)
  EXECUTE FUNCTION record_appointment_state();
