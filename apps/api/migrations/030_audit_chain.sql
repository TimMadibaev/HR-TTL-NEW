CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE audit_chain_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_sequence bigint NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  last_hash bytea NOT NULL DEFAULT decode(repeat('00',32),'hex') CHECK (octet_length(last_hash)=32),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO audit_chain_state(singleton) VALUES (true);

CREATE TABLE audit_chain_index (
  chain_sequence bigint PRIMARY KEY CHECK (chain_sequence > 0),
  source_table text NOT NULL,
  source_id bigint NOT NULL,
  event_created_at timestamptz NOT NULL,
  event_payload jsonb NOT NULL,
  previous_hash bytea NOT NULL CHECK (octet_length(previous_hash)=32),
  record_hash bytea NOT NULL CHECK (octet_length(record_hash)=32),
  UNIQUE (source_table,source_id)
);
CREATE INDEX audit_chain_index_created_idx ON audit_chain_index(event_created_at,chain_sequence);

CREATE TABLE audit_anchor_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anchor_date date NOT NULL UNIQUE,
  chain_sequence bigint NOT NULL CHECK (chain_sequence >= 0),
  entry_count bigint NOT NULL CHECK (entry_count >= 0),
  root_hash char(64) NOT NULL CHECK (root_hash ~ '^[0-9a-f]{64}$'),
  payload_sha256 char(64) NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('pending','delivered','failed')),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count > 0),
  receipt_id text,
  receiver_timestamp timestamptz,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  CHECK ((status='delivered' AND receipt_id IS NOT NULL AND receiver_timestamp IS NOT NULL AND delivered_at IS NOT NULL)
    OR status<>'delivered')
);

ALTER TABLE operational_incidents DROP CONSTRAINT operational_incidents_source_type_check;
ALTER TABLE operational_incidents ADD CONSTRAINT operational_incidents_source_type_check
  CHECK (source_type IN ('personnel_application','outbox_publish','employee_export','audit_anchor'));

DO $migration$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'access_audit_events','api_rate_limit_audit_events','auth_audit_events','credential_audit_events',
    'document_audit_events','export_audit_events','integration_audit_events','organization_audit_events',
    'personnel_audit_events','staffing_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN chain_sequence bigint, ADD COLUMN previous_hash bytea, ADD COLUMN record_hash bytea',table_name);
    EXECUTE format('LOCK TABLE %I IN ACCESS EXCLUSIVE MODE',table_name);
  END LOOP;
END
$migration$;

CREATE TEMP TABLE audit_chain_backfill (
  source_table text NOT NULL,
  source_id bigint NOT NULL,
  event_created_at timestamptz NOT NULL
) ON COMMIT DROP;

INSERT INTO audit_chain_backfill(source_table,source_id,event_created_at)
SELECT 'access_audit_events',id,created_at FROM access_audit_events UNION ALL
SELECT 'api_rate_limit_audit_events',id,created_at FROM api_rate_limit_audit_events UNION ALL
SELECT 'auth_audit_events',id,created_at FROM auth_audit_events UNION ALL
SELECT 'credential_audit_events',id,created_at FROM credential_audit_events UNION ALL
SELECT 'document_audit_events',id,created_at FROM document_audit_events UNION ALL
SELECT 'export_audit_events',id,created_at FROM export_audit_events UNION ALL
SELECT 'integration_audit_events',id,created_at FROM integration_audit_events UNION ALL
SELECT 'organization_audit_events',id,created_at FROM organization_audit_events UNION ALL
SELECT 'personnel_audit_events',id,created_at FROM personnel_audit_events UNION ALL
SELECT 'staffing_audit_events',id,created_at FROM staffing_audit_events;

DO $backfill$
DECLARE
  item record;
  payload jsonb;
  sequence_number bigint := 0;
  prior_hash bytea := decode(repeat('00',32),'hex');
  current_hash bytea;
BEGIN
  FOR item IN SELECT * FROM audit_chain_backfill ORDER BY event_created_at,source_table,source_id LOOP
    sequence_number := sequence_number + 1;
    EXECUTE format('SELECT to_jsonb(row_value)-ARRAY[''chain_sequence'',''previous_hash'',''record_hash''] FROM %I row_value WHERE id=$1',item.source_table)
      INTO STRICT payload USING item.source_id;
    current_hash := digest(prior_hash || convert_to(
      sequence_number::text || chr(31) || item.source_table || chr(31) || item.source_id::text || chr(31) || payload::text,
      'UTF8'),'sha256');
    EXECUTE format('UPDATE %I SET chain_sequence=$1,previous_hash=$2,record_hash=$3 WHERE id=$4',item.source_table)
      USING sequence_number,prior_hash,current_hash,item.source_id;
    INSERT INTO audit_chain_index(chain_sequence,source_table,source_id,event_created_at,event_payload,previous_hash,record_hash)
      VALUES (sequence_number,item.source_table,item.source_id,item.event_created_at,payload,prior_hash,current_hash);
    prior_hash := current_hash;
  END LOOP;
  UPDATE audit_chain_state SET last_sequence=sequence_number,last_hash=prior_hash,updated_at=now() WHERE singleton;
END
$backfill$;

CREATE FUNCTION ttl_hr_audit_chain_before_insert() RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE
  state audit_chain_state%ROWTYPE;
  payload jsonb;
BEGIN
  SELECT * INTO STRICT state FROM audit_chain_state WHERE singleton FOR UPDATE;
  NEW.chain_sequence := state.last_sequence + 1;
  NEW.previous_hash := state.last_hash;
  payload := to_jsonb(NEW)-ARRAY['chain_sequence','previous_hash','record_hash'];
  NEW.record_hash := digest(NEW.previous_hash || convert_to(
    NEW.chain_sequence::text || chr(31) || TG_TABLE_NAME || chr(31) || NEW.id::text || chr(31) || payload::text,
    'UTF8'),'sha256');
  UPDATE audit_chain_state SET last_sequence=NEW.chain_sequence,last_hash=NEW.record_hash,updated_at=now() WHERE singleton;
  RETURN NEW;
END
$function$;

CREATE FUNCTION ttl_hr_audit_chain_after_insert() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  INSERT INTO audit_chain_index(chain_sequence,source_table,source_id,event_created_at,event_payload,previous_hash,record_hash)
  VALUES (NEW.chain_sequence,TG_TABLE_NAME,NEW.id,NEW.created_at,
    to_jsonb(NEW)-ARRAY['chain_sequence','previous_hash','record_hash'],NEW.previous_hash,NEW.record_hash);
  RETURN NULL;
END
$function$;

CREATE FUNCTION ttl_hr_audit_chain_immutable() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  RAISE EXCEPTION 'audit chain records are append-only' USING ERRCODE='55000';
END
$function$;

CREATE TRIGGER audit_chain_index_immutable BEFORE UPDATE OR DELETE ON audit_chain_index
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_immutable();
CREATE TRIGGER audit_chain_state_no_delete BEFORE DELETE ON audit_chain_state
  FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_immutable();

DO $triggers$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'access_audit_events','api_rate_limit_audit_events','auth_audit_events','credential_audit_events',
    'document_audit_events','export_audit_events','integration_audit_events','organization_audit_events',
    'personnel_audit_events','staffing_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN chain_sequence SET NOT NULL, ALTER COLUMN previous_hash SET NOT NULL, ALTER COLUMN record_hash SET NOT NULL',table_name);
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I(chain_sequence)','audit_chain_'||table_name||'_sequence_uq',table_name);
    EXECUTE format('CREATE TRIGGER audit_chain_before_insert BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_before_insert()',table_name);
    EXECUTE format('CREATE TRIGGER audit_chain_after_insert AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION ttl_hr_audit_chain_after_insert()',table_name);
  END LOOP;
END
$triggers$;

CREATE FUNCTION audit_chain_verify()
RETURNS TABLE(is_valid boolean,entry_count bigint,last_sequence bigint,root_hash text,error_code text)
LANGUAGE plpgsql STABLE AS $function$
DECLARE
  item record;
  expected_sequence bigint := 0;
  expected_previous bytea := decode(repeat('00',32),'hex');
  expected_hash bytea;
  state audit_chain_state%ROWTYPE;
BEGIN
  SELECT * INTO STRICT state FROM audit_chain_state WHERE singleton;
  FOR item IN SELECT * FROM audit_chain_index ORDER BY chain_sequence LOOP
    expected_sequence := expected_sequence + 1;
    IF item.chain_sequence<>expected_sequence OR item.previous_hash<>expected_previous THEN
      RETURN QUERY SELECT false,expected_sequence-1,state.last_sequence,encode(state.last_hash,'hex'),'chain_link_mismatch';
      RETURN;
    END IF;
    expected_hash := digest(item.previous_hash || convert_to(
      item.chain_sequence::text || chr(31) || item.source_table || chr(31) || item.source_id::text || chr(31) || item.event_payload::text,
      'UTF8'),'sha256');
    IF item.record_hash<>expected_hash THEN
      RETURN QUERY SELECT false,expected_sequence-1,state.last_sequence,encode(state.last_hash,'hex'),'record_hash_mismatch';
      RETURN;
    END IF;
    expected_previous := item.record_hash;
  END LOOP;
  IF state.last_sequence<>expected_sequence OR state.last_hash<>expected_previous THEN
    RETURN QUERY SELECT false,expected_sequence,state.last_sequence,encode(state.last_hash,'hex'),'chain_state_mismatch';
    RETURN;
  END IF;
  RETURN QUERY SELECT true,expected_sequence,state.last_sequence,encode(state.last_hash,'hex'),NULL::text;
END
$function$;

CREATE FUNCTION audit_chain_verify_source(input_sequence bigint)
RETURNS TABLE(is_valid boolean,error_code text) LANGUAGE plpgsql STABLE AS $function$
DECLARE item audit_chain_index%ROWTYPE; current_payload jsonb;
BEGIN
  SELECT * INTO item FROM audit_chain_index WHERE chain_sequence=input_sequence;
  IF NOT FOUND THEN RETURN QUERY SELECT false,'chain_entry_missing'::text; RETURN; END IF;
  EXECUTE format('SELECT to_jsonb(row_value)-ARRAY[''chain_sequence'',''previous_hash'',''record_hash''] FROM %I row_value WHERE id=$1',item.source_table)
    INTO current_payload USING item.source_id;
  IF current_payload IS NULL THEN RETURN QUERY SELECT false,'source_missing'::text; RETURN; END IF;
  RETURN QUERY SELECT current_payload=item.event_payload,
    CASE WHEN current_payload=item.event_payload THEN NULL::text ELSE 'source_payload_mismatch'::text END;
END
$function$;
