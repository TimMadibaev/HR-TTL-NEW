import type { PoolClient } from 'pg';
import { encryptPii, piiLookup } from './pii.crypto';

export async function encryptLegacyRows(client: PoolClient, key: Buffer): Promise<number> {
  const rows=await client.query<{id:string;inn:string|null;passport_series:string|null;
    passport_number:string|null;passport_key:string|null;inn_ciphertext:string|null;
    passport_series_ciphertext:string|null;passport_number_ciphertext:string|null}>(
    `SELECT id,inn,passport_series,passport_number,passport_key,inn_ciphertext,
      passport_series_ciphertext,passport_number_ciphertext FROM employees
      WHERE inn IS NOT NULL OR passport_series IS NOT NULL OR passport_number IS NOT NULL OR passport_key IS NOT NULL`);
  for (const row of rows.rows) {
    if (row.inn_ciphertext || row.passport_series_ciphertext || row.passport_number_ciphertext) {
      throw new Error('Mixed plaintext and ciphertext in employee row');
    }
    const passportKey=row.passport_series && row.passport_number
      ? `${row.passport_series.toLocaleUpperCase('ru').replace(/\s/g,'')}:${row.passport_number.replace(/\s/g,'')}` : null;
    if ((row.passport_key ?? null)!==passportKey) throw new Error('Legacy passport lookup mismatch');
    await client.query(`UPDATE employees SET
      inn_ciphertext=$2,inn_lookup=$3,passport_series_ciphertext=$4,
      passport_number_ciphertext=$5,passport_lookup=$6,
      inn=NULL,passport_series=NULL,passport_number=NULL,passport_key=NULL WHERE id=$1`,
    [row.id,row.inn ? encryptPii(key,row.id,'inn',row.inn) : null,
      row.inn ? piiLookup(key,'inn',row.inn) : null,
      row.passport_series ? encryptPii(key,row.id,'passport_series',row.passport_series) : null,
      row.passport_number ? encryptPii(key,row.id,'passport_number',row.passport_number) : null,
      passportKey ? piiLookup(key,'passport',passportKey) : null]);
  }
  return rows.rowCount ?? 0;
}
