ALTER TABLE employees
  ADD COLUMN inn_ciphertext text,
  ADD COLUMN inn_lookup text,
  ADD COLUMN passport_series_ciphertext text,
  ADD COLUMN passport_number_ciphertext text,
  ADD COLUMN passport_lookup text;

CREATE UNIQUE INDEX employees_inn_lookup_unique ON employees (inn_lookup) WHERE inn_lookup IS NOT NULL;
CREATE UNIQUE INDEX employees_passport_lookup_unique ON employees (passport_lookup) WHERE passport_lookup IS NOT NULL;
ALTER TABLE employees ADD CONSTRAINT employees_encrypted_inn_pair CHECK
  ((inn_ciphertext IS NULL AND inn_lookup IS NULL) OR
   (inn_ciphertext IS NOT NULL AND inn_lookup IS NOT NULL));
ALTER TABLE employees ADD CONSTRAINT employees_encrypted_passport_pair CHECK
  ((passport_series_ciphertext IS NULL AND passport_number_ciphertext IS NULL AND passport_lookup IS NULL) OR
   (passport_series_ciphertext IS NOT NULL AND passport_number_ciphertext IS NOT NULL AND passport_lookup IS NOT NULL));
