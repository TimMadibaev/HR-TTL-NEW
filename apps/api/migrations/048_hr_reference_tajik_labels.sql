-- Fill missing Tajik labels without replacing translations maintained by administrators.
-- Driving licence category names are the same international symbols in both languages.
DO $$
DECLARE
  translation record;
  previous_data jsonb;
BEGIN
  FOR translation IN
    SELECT entry.id, labels.name_tg
    FROM hr_reference_entries AS entry
    JOIN (VALUES
      ('office', 'HEAD', 'Дафтари асосӣ'),
      ('office', 'SALES_DUSHANBE_1', 'Дафтари фурӯш дар шаҳри Душанбе №1'),
      ('office', 'SALES_DUSHANBE_2', 'Дафтари фурӯш дар шаҳри Душанбе №2'),
      ('office', 'RADIO_NAVO', 'Дафтари Радиои «Наво»'),
      ('office', 'TECH_CENTER', 'Маркази техникӣ'),
      ('office', 'CENTRAL_OFFICE', 'Дафтари марказӣ'),
      ('marital_status', 'single', 'Муҷаррад'),
      ('marital_status', 'married', 'Оиладор'),
      ('marital_status', 'divorced', 'Талоқшуда'),
      ('marital_status', 'widowed', 'Бева / бевазан'),
      ('driver_license_category', 'A', 'A'),
      ('driver_license_category', 'A1', 'A1'),
      ('driver_license_category', 'B', 'B'),
      ('driver_license_category', 'B1', 'B1'),
      ('driver_license_category', 'BE', 'BE'),
      ('driver_license_category', 'C', 'C'),
      ('driver_license_category', 'C1', 'C1'),
      ('driver_license_category', 'C1E', 'C1E'),
      ('driver_license_category', 'CE', 'CE'),
      ('driver_license_category', 'D', 'D'),
      ('driver_license_category', 'D1', 'D1'),
      ('driver_license_category', 'D1E', 'D1E'),
      ('driver_license_category', 'DE', 'DE')
    ) AS labels(category, code, name_tg)
      ON entry.category = labels.category AND lower(entry.code) = lower(labels.code)
    WHERE entry.name_tg IS NULL OR btrim(entry.name_tg) = ''
    FOR UPDATE OF entry
  LOOP
    SELECT to_jsonb(entry) INTO previous_data
    FROM hr_reference_entries AS entry WHERE entry.id = translation.id;

    UPDATE hr_reference_entries
    SET name_tg = translation.name_tg, updated_at = now()
    WHERE id = translation.id;

    INSERT INTO hr_reference_audit_events(entry_id, event_type, before_data, after_data)
    SELECT entry.id, 'translation_backfill', previous_data, to_jsonb(entry)
    FROM hr_reference_entries AS entry WHERE entry.id = translation.id;
  END LOOP;
END $$;
