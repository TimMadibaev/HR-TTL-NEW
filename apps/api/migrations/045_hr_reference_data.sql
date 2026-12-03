CREATE TABLE IF NOT EXISTS hr_reference_entries (
  id uuid PRIMARY KEY,
  category text NOT NULL CHECK (category IN ('department','position','city','office','marital_status','driver_license_category')),
  code text NOT NULL,
  name_ru text NOT NULL,
  name_tg text,
  name_en text,
  source_node_id text REFERENCES organization_nodes(id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS hr_reference_entries_category_code_uq ON hr_reference_entries(category, lower(code));
CREATE UNIQUE INDEX IF NOT EXISTS hr_reference_entries_source_node_uq ON hr_reference_entries(source_node_id) WHERE source_node_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hr_reference_entries_category_sort_idx ON hr_reference_entries(category, sort_order, lower(name_ru));

CREATE TABLE IF NOT EXISTS hr_organization_profile (
  id smallint PRIMARY KEY CHECK (id = 1),
  legal_name_ru text NOT NULL DEFAULT 'ЗАО «Телекомм Технолоджи»',
  legal_name_tg text NOT NULL DEFAULT 'ҶСП «Телекомм Технолоджи»',
  legal_name_en text NOT NULL DEFAULT 'CJSC «Telecomm Technology»',
  short_name text NOT NULL DEFAULT 'TTL',
  legal_form text,
  tax_id text,
  registration_no text,
  address_ru text,
  address_tg text,
  address_en text,
  phone text,
  email text,
  website text,
  logo_url text,
  logo_alt text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO hr_organization_profile (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

INSERT INTO hr_reference_entries (id,category,code,name_ru,name_tg,sort_order) VALUES
  (gen_random_uuid(),'city','AYNI','Айни',NULL,10),
  (gen_random_uuid(),'city','BOKHTAR','Бохтар',NULL,20),
  (gen_random_uuid(),'city','BUSTON','Бустон',NULL,30),
  (gen_random_uuid(),'city','DANGHARA','Дангара',NULL,40),
  (gen_random_uuid(),'city','DUSHANBE','Душанбе',NULL,50),
  (gen_random_uuid(),'city','KULOB','Куляб',NULL,60),
  (gen_random_uuid(),'city','PENJIKENT','Пенджикент',NULL,70),
  (gen_random_uuid(),'city','TURSUNZODA','Турсунзаде',NULL,80),
  (gen_random_uuid(),'city','KHUJAND','Худжанд',NULL,90),
  (gen_random_uuid(),'office','HEAD','Головной офис',NULL,10),
  (gen_random_uuid(),'office','SALES_DUSHANBE_1','Офис продаж г.Душанбе №1',NULL,20),
  (gen_random_uuid(),'office','SALES_DUSHANBE_2','Офис продаж г.Душанбе №2',NULL,30),
  (gen_random_uuid(),'office','RADIO_NAVO','Офис Радио Наво',NULL,40),
  (gen_random_uuid(),'office','TECH_CENTER','Технический центр',NULL,50),
  (gen_random_uuid(),'office','CENTRAL_OFFICE','ЦО',NULL,60),
  (gen_random_uuid(),'marital_status','single','Не состоит в браке','Муҷаррад',10),
  (gen_random_uuid(),'marital_status','married','Состоит в браке','Оиладор',20),
  (gen_random_uuid(),'marital_status','divorced','Разведён(а)','Талоқшуда',30),
  (gen_random_uuid(),'marital_status','widowed','Вдовец / вдова','Бева / бевазан',40),
  (gen_random_uuid(),'driver_license_category','A','A',NULL,10),
  (gen_random_uuid(),'driver_license_category','A1','A1',NULL,20),
  (gen_random_uuid(),'driver_license_category','B','B',NULL,30),
  (gen_random_uuid(),'driver_license_category','B1','B1',NULL,40),
  (gen_random_uuid(),'driver_license_category','BE','BE',NULL,50),
  (gen_random_uuid(),'driver_license_category','C','C',NULL,60),
  (gen_random_uuid(),'driver_license_category','C1','C1',NULL,70),
  (gen_random_uuid(),'driver_license_category','C1E','C1E',NULL,80),
  (gen_random_uuid(),'driver_license_category','CE','CE',NULL,90),
  (gen_random_uuid(),'driver_license_category','D','D',NULL,100),
  (gen_random_uuid(),'driver_license_category','D1','D1',NULL,110),
  (gen_random_uuid(),'driver_license_category','D1E','D1E',NULL,120),
  (gen_random_uuid(),'driver_license_category','DE','DE',NULL,130)
ON CONFLICT (category, lower(code)) DO NOTHING;

CREATE TABLE IF NOT EXISTS hr_reference_audit_events (
  id bigserial PRIMARY KEY,
  entry_id uuid REFERENCES hr_reference_entries(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
