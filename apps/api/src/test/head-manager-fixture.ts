import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

type Principal={employeeId:string;created:boolean};

export class HeadManagerFixture {
  private readonly slots=new Map<string,string>();
  private readonly principals=new Map<string,Principal>();
  private readonly draftIds:string[]=[];
  private readonly appointmentIds:string[]=[];

  constructor(private readonly pool:Pool) {}

  private async employeeFor(userId:string,actorId:string):Promise<string>{
    const known=this.principals.get(userId);if(known)return known.employeeId;
    const existing=await this.pool.query<{employee_id:string|null}>('SELECT employee_id FROM users WHERE id=$1',[userId]);
    if(!existing.rowCount)throw new Error('Head-manager fixture user does not exist');
    if(existing.rows[0]!.employee_id){
      this.principals.set(userId,{employeeId:existing.rows[0]!.employee_id!,created:false});
      return existing.rows[0]!.employee_id!;
    }
    const employeeId=randomUUID();
    await this.pool.query(`INSERT INTO employees
      (id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Руководитель','Тестовый','1980-01-01',$2,'active',$3)`,
    [employeeId,`head-manager-${employeeId}`,actorId]);
    await this.pool.query('UPDATE users SET employee_id=$2 WHERE id=$1',[userId,employeeId]);
    this.principals.set(userId,{employeeId,created:true});return employeeId;
  }

  private async slotFor(nodeId:string,actorId:string):Promise<string>{
    const known=this.slots.get(nodeId);if(known)return known;
    const slotId=randomUUID();
    await this.pool.query(`INSERT INTO staffing_slots
      (id,code,position_id,position_name,snapshot_version,planned_fte,effective_from,status,is_head,created_by)
      VALUES ($1,$2,$3,$3,'2026-05-19',1,'2000-01-01','active',true,$4)`,
    [slotId,`HEAD-${randomUUID()}`,nodeId,actorId]);
    this.slots.set(nodeId,slotId);return slotId;
  }

  async assign(nodeId:string,userId:string,actorId:string):Promise<void>{
    const slotId=await this.slotFor(nodeId,actorId);const employeeId=await this.employeeFor(userId,actorId);
    await this.unassign(nodeId);
    const draftId=randomUUID();const appointmentId=randomUUID();
    await this.pool.query(`INSERT INTO personnel_change_drafts
      (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,
       submitted_at,decided_at,decided_by,applied_at)
      VALUES ($1,$2,'hire','applied','Тестовое руководящее назначение','2026-05-19',$3,
        '2000-01-01','2000-01-01 00:00:00+05',now(),now(),$3,now())`,[draftId,employeeId,actorId]);
    await this.pool.query(`INSERT INTO appointments
      (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by,staffing_slot_id)
      VALUES ($1,$2,$3,'primary',$4,$4,'2026-05-19',1,'2000-01-01','active',$5,$6)`,
    [appointmentId,employeeId,draftId,nodeId,actorId,slotId]);
    this.draftIds.push(draftId);this.appointmentIds.push(appointmentId);
  }

  async unassign(nodeId:string):Promise<void>{
    const slotId=this.slots.get(nodeId);if(!slotId)return;
    await this.pool.query(`UPDATE appointments SET status='ended',effective_to=(now() AT TIME ZONE 'Asia/Dushanbe')::date
      WHERE staffing_slot_id=$1 AND status='active'`,[slotId]);
  }

  async cleanup():Promise<void>{
    if(this.appointmentIds.length)await this.pool.query('DELETE FROM appointments WHERE id=ANY($1::uuid[])',[this.appointmentIds]);
    if(this.draftIds.length)await this.pool.query('DELETE FROM personnel_change_drafts WHERE id=ANY($1::uuid[])',[this.draftIds]);
    for(const [userId,principal] of this.principals){
      if(principal.created)await this.pool.query('UPDATE users SET employee_id=NULL WHERE id=$1 AND employee_id=$2',[userId,principal.employeeId]);
    }
    if(this.slots.size){
      const slotIds=[...this.slots.values()];
      await this.pool.query('UPDATE appointments SET staffing_slot_id=NULL WHERE staffing_slot_id=ANY($1::uuid[])',[slotIds]);
      await this.pool.query('DELETE FROM staffing_slots WHERE id=ANY($1::uuid[])',[slotIds]);
    }
    const created=[...this.principals.values()].filter((item)=>item.created).map((item)=>item.employeeId);
    if(created.length)await this.pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[created]);
  }
}
