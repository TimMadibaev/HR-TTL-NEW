import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser, CreateContractDraftRequest, HireDraftResponse, LaborContract } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { DatabaseService } from '../database.service';

type PositionRow={id:string;position_id:string;position_name:string;kind:'primary'|'secondary';fte:string;
  effective_from:string;effective_to:string|null;status:'planned'|'active'|'ended'|'cancelled'};

@Injectable()
export class ContractsService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  private async employeePositions(client:PoolClient|DatabaseService['pool'],employeeId:string):Promise<PositionRow[]> {
    const result=await client.query<PositionRow>(`SELECT id,position_id,position_name,kind,fte::text,
      effective_from::text,effective_to::text,status FROM appointments
      WHERE employee_id=$1 AND status IN ('active','planned','ended') ORDER BY effective_from DESC,id`,[employeeId]);
    return result.rows;
  }

  private async assertVisible(employeeId:string,user:AuthUser):Promise<PositionRow[]> {
    const exists=await this.db.pool.query<{status:string}>('SELECT status FROM employees WHERE id=$1',[employeeId]);
    if (!exists.rowCount) throw new NotFoundException('Сотрудник не найден');
    const positions=await this.employeePositions(this.db.pool,employeeId);
    const context=await this.access.context(user);
    const ids=positions.map((row)=>row.position_id);
    if (!this.access.canView(context,'work',ids,false,!(user.role==='department_manager' && exists.rows[0]!.status==='terminated'))) {
      throw new ForbiddenException('Нет доступа к договорам сотрудника');
    }
    return positions;
  }

  async list(employeeId:string,user:AuthUser):Promise<{items:LaborContract[]}> {
    await this.assertVisible(employeeId,user);
    const result=await this.db.pool.query<{id:string;employee_id:string;number:string;type:LaborContract['type'];signed_at:string;
      effective_from:string;effective_to:string|null;probation_until:string|null;status:LaborContract['status'];
      basis_document_id:string|null;created_at:Date}>(`SELECT id,employee_id,number,type,signed_at::text,effective_from::text,
      effective_to::text,probation_until::text,status,basis_document_id,created_at FROM contracts
      WHERE employee_id=$1 ORDER BY effective_from DESC,id`,[employeeId]);
    return {items:result.rows.map((row)=>({id:row.id,employeeId:row.employee_id,number:row.number,type:row.type,
      signedAt:row.signed_at,effectiveFrom:row.effective_from,effectiveTo:row.effective_to,
      probationUntil:row.probation_until,status:row.status,basisDocumentId:row.basis_document_id,
      createdAt:row.created_at.toISOString()}))};
  }

  async createDraft(employeeId:string,input:CreateContractDraftRequest,user:AuthUser):Promise<HireDraftResponse> {
    const positions=await this.assertVisible(employeeId,user);
    const primary=positions.find((row)=>row.kind==='primary' && row.status==='active');
    if (!primary) throw new ConflictException('Для договора требуется действующая основная должность');
    await this.access.assertCanCreateDraft(user,[primary.position_id]);
    const today=(await this.db.pool.query<{date:string}>("SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS date")).rows[0]!.date;
    if (input.effectiveFrom<today) throw new BadRequestException('Дата начала договора не может быть в прошлом');
    const client=await this.db.pool.connect();
    const draftId=randomUUID();const contractId=randomUUID();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802617,hashtext($1::text))',[employeeId]);
      await client.query('SELECT pg_advisory_xact_lock(19802618,hashtext(lower($1::text)))',[input.number]);
      const employee=await client.query<{status:string}>('SELECT status FROM employees WHERE id=$1 FOR UPDATE',[employeeId]);
      if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
      if (employee.rows[0]!.status!=='active') throw new ConflictException('Договор можно оформить только действующему сотруднику');
      const duplicate=await client.query(`SELECT 1 FROM contracts WHERE lower(number)=lower($1)
        UNION ALL SELECT 1 FROM personnel_change_draft_contracts c JOIN personnel_change_drafts d ON d.id=c.draft_id
        WHERE lower(c.number)=lower($1) AND d.status IN ('draft','pending_approval','approved') LIMIT 1`,[input.number]);
      if (duplicate.rowCount) throw new ConflictException('Договор с таким номером уже существует');
      const open=await client.query(`SELECT 1 FROM contracts WHERE employee_id=$1 AND status='active'
        UNION ALL SELECT 1 FROM personnel_change_drafts WHERE employee_id=$1 AND type='contract_create'
          AND status IN ('draft','pending_approval','approved') LIMIT 1`,[employeeId]);
      if (open.rowCount) throw new ConflictException('У сотрудника уже есть действующий или незавершённый договор');
      if (input.basisDocumentId) {
        const document=await client.query(`SELECT 1 FROM employee_documents WHERE id=$1 AND employee_id=$2
          AND document_type='contract' AND status='clean'`,[input.basisDocumentId,employeeId]);
        if (!document.rowCount) throw new BadRequestException('Основание должно быть проверенным документом договора этого сотрудника');
      }
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at)
        VALUES ($1,$2,'contract_create','draft',$3,1,$4,$5,$5::date::timestamp AT TIME ZONE 'Asia/Dushanbe')`,
      [draftId,employeeId,input.basis,user.id,input.effectiveFrom]);
      await client.query(`INSERT INTO personnel_change_draft_contracts
        (draft_id,contract_id,number,type,signed_at,effective_from,effective_to,probation_until,basis_document_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[draftId,contractId,input.number,input.type,input.signedAt,
        input.effectiveFrom,input.effectiveTo ?? null,input.probationUntil ?? null,input.basisDocumentId ?? null]);
      await client.query(`INSERT INTO personnel_change_draft_appointments (draft_id,appointment_id) VALUES ($1,$2)`,
        [draftId,primary.id]);
      await client.query("INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'draft_created')",[draftId,user.id]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
