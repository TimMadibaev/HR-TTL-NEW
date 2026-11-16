import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser, EmployeeDetail, EmployeeList, EndSecondaryDraftRequest, HireDraftRequest, HireDraftResponse,
  OrganizationNode, TransferPrimaryDraftRequest } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';
import { AccessService } from '../access/access.service';
import { approvedStructure } from '../organization/approved-structure';
import { getConfig } from '../config';
import { decryptPii, encryptPii, piiLookup } from './pii.crypto';

function clean(value: string | undefined): string | null { return value?.trim() || null; }
function nameKey(e: HireDraftRequest['employee']): string {
  return [e.lastName, e.firstName, e.middleName ?? ''].join(' ').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}
function position(id: string, nodes: OrganizationNode[] = approvedStructure.roots): OrganizationNode | null {
  for (const node of nodes) {
    if (node.id === id) return node.kind === 'position' ? node : null;
    const found = position(id, node.children);
    if (found) return found;
  }
  return null;
}
function validateAssignments(assignments: HireDraftRequest['assignments']): void {
  if (assignments.filter((item) => item.kind === 'primary').length !== 1) {
    throw new BadRequestException('Требуется ровно одно основное назначение');
  }
  for (const item of assignments) {
    if (!position(item.positionId)) throw new BadRequestException('Должность отсутствует в утверждённой схеме');
    if (item.effectiveTo && item.effectiveTo < item.effectiveFrom) throw new BadRequestException('Неверный период назначения');
    if (Math.abs(Math.round(item.fte * 100) - item.fte * 100) > 1e-8) throw new BadRequestException('Доля ставки задаётся с точностью до 0,01');
  }
  for (const date of new Set(assignments.map((item) => item.effectiveFrom))) {
    const total = assignments.filter((item) => item.effectiveFrom <= date && (!item.effectiveTo || item.effectiveTo >= date))
      .reduce((sum, item) => sum + Math.round(item.fte * 100), 0);
    if (total > 200) throw new BadRequestException('Суммарная занятость превышает 2,0 ставки');
  }
}

@Injectable()
export class PeopleService {
  constructor(private readonly db: DatabaseService, private readonly access: AccessService) {}

  async list(limit: number, offset: number, user: AuthUser): Promise<EmployeeList> {
    const access = await this.access.context(user);
    const result = await this.db.pool.query<{
      id: string; full_name: string; status: EmployeeList['items'][number]['status']; primary_position_name: string | null;
      total_fte: string; secondary_count: string; position_ids: string[];
    }>(`SELECT e.id, concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name, e.status,
      coalesce(
        max(a.position_name) FILTER (WHERE a.kind='primary' AND a.status='active'),
        max(a.position_name) FILTER (WHERE a.kind='primary' AND a.status='planned'
          AND appointment_draft.type='hire' AND appointment_draft.status<>'rejected')
      ) AS primary_position_name,
      coalesce(sum(a.fte) FILTER (WHERE a.status='active'),peak.total_fte,0)::text AS total_fte,
      (CASE WHEN e.status='candidate'
        THEN count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='planned')
        ELSE count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='active') END)::text AS secondary_count,
      coalesce(array_remove(array_agg(a.position_id) FILTER (WHERE a.status='active'
        OR (a.status='planned' AND appointment_draft.type='hire' AND appointment_draft.status<>'rejected')),NULL),ARRAY[]::text[]) AS position_ids
      FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
      LEFT JOIN personnel_change_drafts appointment_draft ON appointment_draft.id=a.draft_id
      LEFT JOIN LATERAL (
        SELECT max(at_start.fte_at_date) AS total_fte FROM (
          SELECT sum(active.fte) AS fte_at_date
          FROM (SELECT DISTINCT a1.effective_from FROM appointments a1
            JOIN personnel_change_drafts d1 ON d1.id=a1.draft_id
            WHERE a1.employee_id=e.id AND a1.status='planned' AND d1.type='hire' AND d1.status<>'rejected') start_date
          JOIN appointments active ON active.employee_id=e.id AND active.status='planned'
          JOIN personnel_change_drafts active_draft ON active_draft.id=active.draft_id
            AND active_draft.type='hire' AND active_draft.status<>'rejected'
            AND active.effective_from <= start_date.effective_from
            AND (active.effective_to IS NULL OR active.effective_to >= start_date.effective_from)
          GROUP BY start_date.effective_from
        ) at_start
      ) peak ON true
      GROUP BY e.id,peak.total_fte ORDER BY e.last_name,e.first_name,e.id`);
    const visible = result.rows.filter((row) => this.access.canView(access,'work',row.position_ids));
    return { items: visible.slice(offset,offset+limit).map((r) => ({ id: r.id, fullName: r.full_name, status: r.status,
      primaryPositionName: r.primary_position_name, totalFte: Number(r.total_fte), secondaryCount: Number(r.secondary_count) })),
      total: visible.length, limit, offset };
  }

  async detail(id: string, user: AuthUser): Promise<EmployeeDetail> {
    const result = await this.db.pool.query<{
      id: string; full_name: string; status: EmployeeDetail['employee']['status']; birth_date: string;
      inn_ciphertext: string | null; passport_series_ciphertext: string | null; passport_number_ciphertext: string | null;
    }>(`SELECT id,concat_ws(' ',last_name,first_name,middle_name) AS full_name,status,
      birth_date::text,inn_ciphertext,passport_series_ciphertext,passport_number_ciphertext FROM employees WHERE id=$1`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Сотрудник не найден');
    const appointments = await this.db.pool.query<{id:string;kind:'primary'|'secondary';position_id:string;position_name:string;
      fte:string;effective_from:string;effective_to:string|null;status:'planned'|'active'|'ended'|'cancelled'}>(
      `SELECT a.id,a.kind,a.position_id,a.position_name,a.fte::text,a.effective_from::text,a.effective_to::text,a.status
       FROM appointments a JOIN personnel_change_drafts d ON d.id=a.draft_id
       WHERE a.employee_id=$1 AND (a.status IN ('active','ended')
         OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected'))
       ORDER BY a.effective_from,a.kind`, [id]);
    const access = await this.access.context(user);
    const accessPositions=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE a.employee_id=$1
        AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected'))`,[id]);
    const ids=accessPositions.rows.map((appointment)=>appointment.position_id);
    if (!this.access.canView(access,'work',ids)) throw new ForbiddenException('Нет доступа к карточке');
    const personal=this.access.canView(access,'personal',ids);
    const sensitive=this.access.canView(access,'sensitive',ids);
    const piiKey=getConfig().piiKey;
    const inn=sensitive ? decryptPii(piiKey,id,'inn',row.inn_ciphertext) : null;
    const passportSeries=sensitive ? decryptPii(piiKey,id,'passport_series',row.passport_series_ciphertext) : null;
    const passportNumber=sensitive ? decryptPii(piiKey,id,'passport_number',row.passport_number_ciphertext) : null;
    if (sensitive) await this.access.auditSensitiveView(user.id,id);
    return { employee: { id: row.id, fullName: row.full_name, status: row.status, birthDate: personal ? row.birth_date : null,
      inn,passportSeries,passportNumber }, visibility:{personal,sensitive},
      assignments: appointments.rows.map((a) => ({ id:a.id, kind:a.kind, positionId:a.position_id,
        positionName:a.position_name, fte:Number(a.fte), effectiveFrom:a.effective_from,
        effectiveTo:a.effective_to, status:a.status })) };
  }

  async createHireDraft(input: HireDraftRequest, userId: string): Promise<HireDraftResponse> {
    validateAssignments(input.assignments);
    const e = input.employee;
    const inn = clean(e.inn);
    const series = clean(e.passportSeries);
    const number = clean(e.passportNumber);
    if (Boolean(series) !== Boolean(number)) throw new BadRequestException('Укажите серию и номер паспорта вместе');
    const passportKey = series && number ? `${series.toLocaleUpperCase('ru').replace(/\s/g,'')}:${number.replace(/\s/g,'')}` : null;
    const piiKey=getConfig().piiKey;
    const innLookup=inn ? piiLookup(piiKey,'inn',inn) : null;
    const passportLookup=passportKey ? piiLookup(piiKey,'passport',passportKey) : null;
    const key = nameKey(e);
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802613)');
      const duplicate = await client.query('SELECT id FROM employees WHERE ($1::text IS NOT NULL AND inn_lookup=$1) OR ($2::text IS NOT NULL AND passport_lookup=$2) LIMIT 1', [innLookup,passportLookup]);
      if (duplicate.rowCount) throw new ConflictException({code:'IDENTITY_DUPLICATE',message:'ИНН или паспорт уже указан в другой карточке'});
      const nameMatch = await client.query('SELECT id FROM employees WHERE name_key=$1 AND birth_date=$2 LIMIT 1', [key,e.birthDate]);
      if (nameMatch.rowCount && !input.confirmNameBirthMatch) throw new ConflictException({code:'NAME_BIRTH_MATCH',message:'Найдена карточка с тем же ФИО и датой рождения. Проверьте и подтвердите создание.'});
      const employeeId=randomUUID(); const draftId=randomUUID();
      await client.query(`INSERT INTO employees (id,last_name,first_name,middle_name,birth_date,
        inn_ciphertext,inn_lookup,passport_series_ciphertext,passport_number_ciphertext,passport_lookup,name_key,status,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'candidate',$12)`,
      [employeeId,e.lastName,e.firstName,clean(e.middleName),e.birthDate,
        inn ? encryptPii(piiKey,employeeId,'inn',inn) : null,innLookup,
        series ? encryptPii(piiKey,employeeId,'passport_series',series) : null,
        number ? encryptPii(piiKey,employeeId,'passport_number',number) : null,
        passportLookup,key,userId]);
      const effectiveDate=input.assignments.find((assignment)=>assignment.kind==='primary')!.effectiveFrom;
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,confirmed_name_birth_match,snapshot_version,created_by,effective_date,effective_at)
        VALUES ($1,$2,'hire','draft',$3,$4,$5,$6,$7,$7::date::timestamp AT TIME ZONE 'Asia/Dushanbe')`,
      [draftId,employeeId,input.basis,Boolean(nameMatch.rowCount),approvedStructure.snapshotVersion,userId,effectiveDate]);
      for (const a of input.assignments) {
        await client.query(`INSERT INTO appointments (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,effective_to,status,created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'planned',$11)`,
        [randomUUID(),employeeId,draftId,a.kind,a.positionId,position(a.positionId)!.name,approvedStructure.snapshotVersion,a.fte,a.effectiveFrom,a.effectiveTo ?? null,userId]);
      }
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'draft_created')`,[draftId,userId]);
      if (nameMatch.rowCount) await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'name_birth_match_confirmed')`,[draftId,userId]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch (error) {
      await client.query('ROLLBACK');
      if ((error as {code?:string}).code === '23505') throw new ConflictException({code:'IDENTITY_DUPLICATE',message:'ИНН или паспорт уже указан в другой карточке'});
      throw error;
    } finally { client.release(); }
  }

  async createEndSecondaryDraft(employeeId:string,appointmentId:string,input:EndSecondaryDraftRequest,
    user:AuthUser):Promise<HireDraftResponse> {
    const target=await this.db.pool.query<{employee_id:string;kind:string;status:string;effective_from:string;
      effective_to:string|null;position_id:string}>(`SELECT employee_id,kind,status,effective_from::text,
      effective_to::text,position_id FROM appointments WHERE id=$1`,[appointmentId]);
    const appointment=target.rows[0];
    if (!appointment || appointment.employee_id!==employeeId) throw new NotFoundException('Совмещение не найдено');
    if (appointment.kind!=='secondary') throw new BadRequestException('Основную должность нельзя завершить как совмещение');
    if (appointment.status!=='active') throw new ConflictException('Завершить можно только действующее совмещение');
    if (input.effectiveDate<appointment.effective_from) throw new BadRequestException('Дата завершения раньше начала совмещения');
    if (appointment.effective_to && input.effectiveDate>appointment.effective_to) {
      throw new BadRequestException('Дата завершения выходит за действующий период');
    }
    await this.access.assertCanCreateDraft(user,[appointment.position_id]);
    const draftId=randomUUID();
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802615)');
      const locked=await client.query<{status:string;kind:string}>(
        'SELECT status,kind FROM appointments WHERE id=$1 AND employee_id=$2 FOR UPDATE',[appointmentId,employeeId]);
      if (!locked.rowCount) throw new NotFoundException('Совмещение не найдено');
      if (locked.rows[0]!.kind!=='secondary' || locked.rows[0]!.status!=='active') {
        throw new ConflictException('Совмещение уже изменилось; обновите карточку');
      }
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,target_appointment_id)
        VALUES ($1,$2,'end_secondary','draft',$3,$4,$5,$6,$6::date::timestamp AT TIME ZONE 'Asia/Dushanbe',$7)`,
      [draftId,employeeId,input.basis,approvedStructure.snapshotVersion,user.id,input.effectiveDate,appointmentId]);
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
        VALUES ($1,$2,'draft_created')`,[draftId,user.id]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch(error) {
      await client.query('ROLLBACK');
      if ((error as {code?:string}).code==='23505') {
        throw new ConflictException('Для этого совмещения уже есть открытый кадровый проект');
      }
      throw error;
    } finally { client.release(); }
  }

  async createTransferPrimaryDraft(employeeId:string,appointmentId:string,input:TransferPrimaryDraftRequest,
    user:AuthUser):Promise<HireDraftResponse> {
    const destination=position(input.positionId);
    if (!destination) throw new BadRequestException('Новая должность отсутствует в утверждённой схеме');
    if (Math.abs(Math.round(input.fte*100)-input.fte*100)>1e-8) {
      throw new BadRequestException('Доля ставки задаётся с точностью до 0,01');
    }
    const target=await this.db.pool.query<{employee_id:string;kind:string;status:string;effective_from:string;
      effective_to:string|null;position_id:string;fte:string}>(`SELECT employee_id,kind,status,effective_from::text,
      effective_to::text,position_id,fte::text FROM appointments WHERE id=$1`,[appointmentId]);
    const current=target.rows[0];
    if (!current || current.employee_id!==employeeId) throw new NotFoundException('Основное назначение не найдено');
    await this.access.assertCanCreateDraft(user,[current.position_id,input.positionId]);
    if (current.kind!=='primary') throw new BadRequestException('Перевести можно только основное назначение');
    if (current.status!=='active') throw new ConflictException('Перевести можно только действующего сотрудника');
    if (input.effectiveDate<current.effective_from || (current.effective_to && input.effectiveDate>current.effective_to)) {
      throw new BadRequestException('Дата перевода выходит за действующий период назначения');
    }
    if (current.position_id===input.positionId && Number(current.fte)===input.fte) {
      throw new BadRequestException('Новая должность и ставка совпадают с текущими');
    }
    const draftId=randomUUID();
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802616)');
      const locked=await client.query<{kind:string;status:string;position_id:string;fte:string}>(
        'SELECT kind,status,position_id,fte::text FROM appointments WHERE id=$1 AND employee_id=$2 FOR UPDATE',
        [appointmentId,employeeId]);
      const lockedCurrent=locked.rows[0];
      if (!lockedCurrent) throw new NotFoundException('Основное назначение не найдено');
      if (lockedCurrent.kind!=='primary' || lockedCurrent.status!=='active') {
        throw new ConflictException('Основное назначение уже изменилось; обновите карточку');
      }
      const others=await client.query<{kind:'primary'|'secondary';fte:string;effective_from:string;effective_to:string|null}>(
        `SELECT kind,fte::text,effective_from::text,effective_to::text FROM appointments
         WHERE employee_id=$1 AND id<>$2 AND status<>'cancelled'
           AND (effective_to IS NULL OR effective_to >= $3)`,
        [employeeId,appointmentId,input.effectiveDate]);
      const dates=new Set([input.effectiveDate,...others.rows
        .filter((item)=>item.effective_from>=input.effectiveDate).map((item)=>item.effective_from)]);
      for (const date of dates) {
        const overlapping=others.rows.filter((item)=>item.effective_from<=date && (!item.effective_to || item.effective_to>=date));
        if (overlapping.some((item)=>item.kind==='primary')) {
          throw new ConflictException('На выбранный период уже запланирована другая основная должность');
        }
        const total=Math.round(input.fte*100)+overlapping.reduce((sum,item)=>sum+Math.round(Number(item.fte)*100),0);
        if (total>200) throw new BadRequestException('После перевода суммарная занятость превысит 2,0 ставки');
      }
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,target_appointment_id)
        VALUES ($1,$2,'transfer_primary','draft',$3,$4,$5,$6,$6::date::timestamp AT TIME ZONE 'Asia/Dushanbe',$7)`,
      [draftId,employeeId,input.basis,approvedStructure.snapshotVersion,user.id,input.effectiveDate,appointmentId]);
      await client.query(`INSERT INTO appointments
        (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
        VALUES ($1,$2,$3,'primary',$4,$5,$6,$7,$8,'planned',$9)`,
      [randomUUID(),employeeId,draftId,input.positionId,destination.name,approvedStructure.snapshotVersion,
        input.fte,input.effectiveDate,user.id]);
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
        VALUES ($1,$2,'draft_created')`,[draftId,user.id]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch(error) {
      await client.query('ROLLBACK');
      if ((error as {code?:string}).code==='23505') {
        throw new ConflictException('Для этой основной должности уже есть открытый проект перевода');
      }
      throw error;
    } finally { client.release(); }
  }
}
