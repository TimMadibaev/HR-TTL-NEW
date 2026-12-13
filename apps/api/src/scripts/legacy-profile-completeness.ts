import { stderr,stdout } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';

type CountRow=Record<string,string>;

async function main():Promise<void>{
  const config=getConfig();
  const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:3000});
  try{
    const summary=await pool.query<CountRow>(`SELECT
      (SELECT count(*)::text FROM employees) employees,
      (SELECT count(*)::text FROM employee_profiles) profiles,
      (SELECT count(*)::text FROM legacy_import_records) import_records,
      (SELECT count(*)::text FROM legacy_import_runs WHERE status='applied') applied_runs,
      (SELECT count(*)::text FROM employee_profile_audit_events WHERE event_type='legacy_enriched') enrichment_events,
      (SELECT count(DISTINCT employee_id)::text FROM employee_documents WHERE document_type='photo') employees_with_photo,
      (SELECT count(*)::text FROM employee_documents WHERE document_type='photo' AND status='clean') clean_photos`);
    const runs=await pool.query<{id:string;source_system:string;records:string}>(`SELECT r.id,r.source_system,
      count(i.id)::text records FROM legacy_import_runs r LEFT JOIN legacy_import_records i ON i.run_id=r.id
      WHERE r.status='applied' GROUP BY r.id,r.source_system ORDER BY r.applied_at DESC NULLS LAST`);
    const coverage=await pool.query<CountRow>(`SELECT
      count(*) FILTER (WHERE last_name_tg IS NOT NULL)::text last_name_tg,
      count(*) FILTER (WHERE first_name_tg IS NOT NULL)::text first_name_tg,
      count(*) FILTER (WHERE middle_name_tg IS NOT NULL)::text middle_name_tg,
      count(*) FILTER (WHERE position_name_tg IS NOT NULL)::text position_name_tg,
      count(*) FILTER (WHERE phone_office IS NOT NULL)::text phone_office,
      count(*) FILTER (WHERE phone_short IS NOT NULL)::text phone_short,
      count(*) FILTER (WHERE work_email IS NOT NULL)::text work_email,
      count(*) FILTER (WHERE work_city IS NOT NULL)::text work_city,
      count(*) FILTER (WHERE work_office IS NOT NULL)::text work_office,
      count(*) FILTER (WHERE contract_until IS NOT NULL)::text contract_until,
      count(*) FILTER (WHERE birth_place_ciphertext IS NOT NULL)::text birth_place,
      count(*) FILTER (WHERE phone_mobile_ciphertext IS NOT NULL)::text phone_mobile,
      count(*) FILTER (WHERE phone_mobile2_ciphertext IS NOT NULL)::text phone_mobile2,
      count(*) FILTER (WHERE telegram_ciphertext IS NOT NULL)::text telegram,
      count(*) FILTER (WHERE address_ciphertext IS NOT NULL)::text address,
      count(*) FILTER (WHERE sin_ciphertext IS NOT NULL)::text sin,
      count(*) FILTER (WHERE marital_status IS NOT NULL)::text marital_status,
      count(*) FILTER (WHERE children_ciphertext IS NOT NULL)::text children,
      count(*) FILTER (WHERE driver_license_ciphertext IS NOT NULL)::text driver_license,
      count(*) FILTER (WHERE military_duty IS NOT NULL)::text military_duty,
      count(*) FILTER (WHERE badge_issue_date IS NOT NULL)::text badge_issue_date,
      count(*) FILTER (WHERE badge_valid_until IS NOT NULL)::text badge_valid_until
      FROM employee_profiles`);
    stdout.write(`${JSON.stringify({summary:summary.rows[0],runs:runs.rows,coverage:coverage.rows[0]})}\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{
  stderr.write(`Legacy profile completeness audit failed: ${error instanceof Error?error.message:'unknown error'}\n`);
  process.exitCode=1;
});
