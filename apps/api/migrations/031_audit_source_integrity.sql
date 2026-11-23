CREATE FUNCTION audit_chain_verify_sources()
RETURNS TABLE(is_valid boolean,error_code text,chain_sequence bigint,source_table text,source_id bigint)
LANGUAGE plpgsql STABLE AS $function$
DECLARE item audit_chain_index%ROWTYPE; current_payload jsonb;
BEGIN
  FOR item IN SELECT * FROM audit_chain_index ORDER BY chain_sequence LOOP
    EXECUTE format('SELECT to_jsonb(row_value)-ARRAY[''chain_sequence'',''previous_hash'',''record_hash''] FROM %I row_value WHERE id=$1',item.source_table)
      INTO current_payload USING item.source_id;
    IF current_payload IS NULL THEN
      RETURN QUERY SELECT false,'source_missing'::text,item.chain_sequence,item.source_table,item.source_id;
      RETURN;
    END IF;
    IF current_payload<>item.event_payload THEN
      RETURN QUERY SELECT false,'source_payload_mismatch'::text,item.chain_sequence,item.source_table,item.source_id;
      RETURN;
    END IF;
  END LOOP;
  RETURN QUERY SELECT true,NULL::text,NULL::bigint,NULL::text,NULL::bigint;
END
$function$;
