import { createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes,randomUUID } from 'node:crypto';
import { mkdir,rename,rm,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { approvedStructure,type AuthUser,type OrganizationNode } from '@ttl-hr/contracts';
import type { Pool } from 'pg';

type Category='work'|'personal'|'sensitive';
type PolicyRow={category:Category;effect:'allow'|'deny';scope:'company'|'unit';unit_id:string};
type AccessContext={user:AuthUser;policies:PolicyRow[];managerNodes:string[]};
type JobRow={id:string;created_by:string;status:string;attempts:number};
type ExportRow={id:string;full_name:string;status:string;primary_position_name:string|null;total_fte:string;
  secondary_count:string;position_ids:string[]};

const MAGIC=Buffer.from('TTLHRX01');
const EXPORT_SALT=Buffer.from('ttl-hr-export-salt');
const EXPORT_INFO=Buffer.from('employee-csv-v1');

function findNode(id:string,nodes:OrganizationNode[]=approvedStructure.roots):OrganizationNode|null {
  for(const node of nodes){if(node.id===id)return node;const child=findNode(id,node.children);if(child)return child;}
  return null;
}
function containsPosition(rootId:string,positionId:string):boolean {
  const root=findNode(rootId);if(!root)return false;
  const visit=(node:OrganizationNode):boolean=>(node.id===positionId&&node.kind==='position')||node.children.some(visit);
  return visit(root);
}
function canView(context:AccessContext,category:Category,positionIds:string[],managerAssignmentScope=true):boolean {
  const {user}=context;if(user.role==='platform_admin')return true;
  const relevant=context.policies.filter((policy)=>policy.category===category&&
    (policy.scope==='company'||positionIds.some((positionId)=>containsPosition(policy.unit_id,positionId))));
  if(relevant.some((policy)=>policy.effect==='deny'))return false;
  if(relevant.some((policy)=>policy.effect==='allow'))return true;
  if(user.role==='hr_specialist'||user.role==='hr_admin')return true;
  if(user.role==='general_director')return category==='work';
  if(managerAssignmentScope&&user.role==='department_manager'&&category==='work'){
    return context.managerNodes.some((nodeId)=>positionIds.some((positionId)=>containsPosition(nodeId,positionId)));
  }
  return false;
}
function exportKey(piiKey:Buffer):Buffer {
  return Buffer.from(hkdfSync('sha256',piiKey,EXPORT_SALT,EXPORT_INFO,32));
}
export function encryptEmployeeExport(piiKey:Buffer,content:Buffer):Buffer {
  const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',exportKey(piiKey),iv);
  const ciphertext=Buffer.concat([cipher.update(content),cipher.final()]);
  return Buffer.concat([MAGIC,iv,cipher.getAuthTag(),ciphertext]);
}
export function decryptEmployeeExport(piiKey:Buffer,content:Buffer):Buffer {
  if(content.length<36||!content.subarray(0,8).equals(MAGIC))throw new Error('invalid export envelope');
  const decipher=createDecipheriv('aes-256-gcm',exportKey(piiKey),content.subarray(8,20));
  decipher.setAuthTag(content.subarray(20,36));
  return Buffer.concat([decipher.update(content.subarray(36)),decipher.final()]);
}
function csvCell(value:unknown):string {
  let text=String(value??'');if(/^[=+\-@]/.test(text))text=`'${text}`;
  return `"${text.replace(/"/g,'""')}"`;
}

export class EmployeeExportProcessor {
  constructor(private readonly pool:Pool,private readonly privateDocumentRoot:string,private readonly piiKey:Buffer) {}

  private async accessContext(user:AuthUser):Promise<AccessContext> {
    if(user.role==='platform_admin')return {user,policies:[],managerNodes:[]};
    const [policies,managers]=await Promise.all([
      this.pool.query<PolicyRow>(`SELECT category,effect,scope,unit_id FROM access_policies
        WHERE (subject_type='role' AND subject_id=$1) OR (subject_type='user' AND subject_id=$2)`,[user.role,user.id]),
      this.pool.query<{node_id:string}>(`SELECT DISTINCT s.position_id node_id
        FROM users u JOIN appointments a ON a.employee_id=u.employee_id AND a.status='active'
        JOIN staffing_slots s ON s.id=a.staffing_slot_id AND s.is_head=true AND s.status='active'
        WHERE u.id=$1 AND u.active=true AND a.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (a.effective_to IS NULL OR a.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
          AND s.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (s.effective_to IS NULL OR s.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)`,[user.id]),
    ]);
    return {user,policies:policies.rows,managerNodes:managers.rows.map((row)=>row.node_id)};
  }

  private async claim(jobId:string):Promise<JobRow|null> {
    const client=await this.pool.connect();
    try{await client.query('BEGIN');
      const found=await client.query<JobRow>(`SELECT id,created_by,status,attempts FROM employee_export_jobs WHERE id=$1 FOR UPDATE`,[jobId]);
      const job=found.rows[0];
      if(!job||job.status!=='queued'){await client.query('COMMIT');return null;}
      const next=await client.query<JobRow>(`UPDATE employee_export_jobs SET status='processing',attempts=attempts+1,
        started_at=now(),last_error=NULL,updated_at=now() WHERE id=$1 RETURNING id,created_by,status,attempts`,[jobId]);
      await client.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type) VALUES ($1,NULL,'started')`,[jobId]);
      await client.query('COMMIT');return next.rows[0]!;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  private async rows(jobId:string):Promise<ExportRow[]> {
    return (await this.pool.query<ExportRow>(`SELECT e.id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) full_name,e.status,
      coalesce(max(a.position_name) FILTER (WHERE a.kind='primary' AND a.status='active'),
        (array_agg(a.position_name ORDER BY a.effective_from DESC,a.id DESC)
          FILTER (WHERE e.status='terminated' AND a.kind='primary' AND a.status='ended'))[1]) primary_position_name,
      coalesce(sum(a.fte) FILTER (WHERE a.status='active'),0)::text total_fte,
      count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='active')::text secondary_count,
      coalesce(array_remove(array_agg(DISTINCT a.position_id) FILTER (WHERE a.status='active'
        OR (e.status='terminated' AND a.status='ended')),NULL),ARRAY[]::text[]) position_ids
      FROM employee_export_job_items i JOIN employees e ON e.id=i.employee_id
      LEFT JOIN appointments a ON a.employee_id=e.id WHERE i.job_id=$1
      GROUP BY e.id ORDER BY e.last_name,e.first_name,e.id`,[jobId])).rows;
  }

  async process(jobId:string,finalAttempt=false):Promise<void> {
    const job=await this.claim(jobId);if(!job)return;
    try{
      const owner=await this.pool.query<{id:string;email:string;display_name:string;role:AuthUser['role']}>(
        'SELECT id,email,display_name,role FROM users WHERE id=$1 AND active=true',[job.created_by]);
      if(!owner.rowCount)throw new Error('export owner unavailable');
      const actor:AuthUser={id:owner.rows[0]!.id,email:owner.rows[0]!.email,displayName:owner.rows[0]!.display_name,role:owner.rows[0]!.role};
      const context=await this.accessContext(actor);const rows=(await this.rows(job.id)).filter((row)=>
        canView(context,'work',row.position_ids,!(row.status==='terminated'&&actor.role==='department_manager')));
      const headings=['ID задачи','Сформировано','Инициатор','ID сотрудника','ФИО','Статус','Основная должность','Суммарная ставка','Совмещений'];
      const generated=new Date().toISOString();const lines=[headings.map(csvCell).join(',')];
      for(const row of rows)lines.push([job.id,generated,actor.displayName,row.id,row.full_name,row.status,
        row.primary_position_name??'',Number(row.total_fte).toFixed(2),row.secondary_count].map(csvCell).join(','));
      const encrypted=encryptEmployeeExport(this.piiKey,Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`,'utf8'));
      const root=resolve(join(this.privateDocumentRoot,'exports'));await mkdir(root,{recursive:true,mode:0o700});
      const finalPath=resolve(join(root,`${job.id}.bin`));const tempPath=resolve(join(root,`${job.id}.${randomUUID()}.tmp`));
      await writeFile(tempPath,encrypted,{flag:'wx',mode:0o600});await rename(tempPath,finalPath);
      const client=await this.pool.connect();
      try{await client.query('BEGIN');
        const changed=await client.query(`UPDATE employee_export_jobs SET status='ready',artifact_path=$2,artifact_sha256=$3,
          byte_size=$4,row_count=$5,completed_at=now(),expires_at=now()+interval '24 hours',last_error=NULL,updated_at=now()
          WHERE id=$1 AND status='processing'`,[job.id,finalPath,createHash('sha256').update(encrypted).digest('hex'),encrypted.length,rows.length]);
        if(changed.rowCount)await client.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type) VALUES ($1,NULL,'ready')`,[job.id]);
        const resolved=await client.query<{id:string}>(`UPDATE operational_incidents SET status='resolved',resolved_at=now(),
          next_retry_at=NULL,updated_at=now() WHERE incident_key=$1 AND status='open' RETURNING id::text`,[`export:${job.id}`]);
        if(resolved.rowCount)await client.query(`INSERT INTO operational_incident_events(incident_id,event_type)
          VALUES ($1,'resolved')`,[resolved.rows[0]!.id]);
        await client.query('COMMIT');
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }catch(error){
      const reason=error instanceof Error?error.message.slice(0,500):'unknown';
      const client=await this.pool.connect();
      try{await client.query('BEGIN');
        await client.query(`UPDATE employee_export_jobs SET status=$2,next_attempt_at=now()+interval '1 minute',
          last_error='Не удалось сформировать файл',updated_at=now() WHERE id=$1 AND status='processing'`,[job.id,finalAttempt?'failed':'queued']);
        await client.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason) VALUES ($1,NULL,'failed',$2)`,[job.id,reason]);
        if(finalAttempt){
          const incident=await client.query<{id:string;attempt_count:number}>(`INSERT INTO operational_incidents
            (incident_key,source_type,source_id,severity,title,summary,error_code,retry_mode)
            VALUES ($1,'employee_export',$2,'error','Не удалось сформировать экспорт',
              'Задача исчерпала повторные попытки. Администратор может запустить её заново.','export_generation_failed','manual')
            ON CONFLICT(incident_key) DO UPDATE SET status='open',error_code='export_generation_failed',
              attempt_count=operational_incidents.attempt_count+1,last_occurred_at=now(),next_retry_at=NULL,
              resolved_at=NULL,updated_at=now() RETURNING id::text,attempt_count`,[`export:${job.id}`,job.id]);
          await client.query(`INSERT INTO operational_incident_events(incident_id,event_type)
            VALUES ($1,$2)`,[incident.rows[0]!.id,incident.rows[0]!.attempt_count===1?'opened':'recurred']);
        }
        await client.query('COMMIT');
      }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
      throw error;
    }
  }

  async expireDue():Promise<number> {
    const rows=await this.pool.query<{id:string;artifact_path:string|null}>(`SELECT id,artifact_path FROM employee_export_jobs
      WHERE status='ready' AND expires_at<=now() ORDER BY expires_at,id LIMIT 100`);let count=0;
    for(const row of rows.rows){const expected=resolve(join(this.privateDocumentRoot,'exports',`${row.id}.bin`));
      if(row.artifact_path&&resolve(row.artifact_path)===expected)await rm(expected,{force:true}).catch(()=>undefined);
      const changed=await this.pool.query(`UPDATE employee_export_jobs SET status='expired',artifact_path=NULL,updated_at=now()
        WHERE id=$1 AND status='ready'`,[row.id]);if(changed.rowCount){count++;await this.pool.query(
          `INSERT INTO export_audit_events(job_id,actor_id,event_type,reason) VALUES ($1,NULL,'expired','Истёк срок хранения 24 часа')`,[row.id]);}}
    return count;
  }
}
