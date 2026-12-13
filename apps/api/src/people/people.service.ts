import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { nextBirthday, type Birthdays } from '@ttl-hr/contracts';
import type { AppointmentHistory, AssignPrimaryDraftRequest, AuthUser, EmployeeDetail, EmployeeList, EmployeePrimaryFilter, EndSecondaryDraftRequest, HireDraftRequest, HireDraftResponse,
  OrganizationNode, TerminateEmployeeDraftRequest, TransferPrimaryDraftRequest,UpdateEmployeeProfileRequest } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';
import { AccessService } from '../access/access.service';
import { approvedStructure } from '../organization/approved-structure';
import { OrganizationService } from '../organization/organization.service';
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
function findOrganizationPath(id:string,nodes:OrganizationNode[],parents:string[]):string[]|null {
  for(const node of nodes){
    if(node.id===id&&node.kind==='position')return parents;
    const next=node.kind==='position'?parents:[...parents,node.name];
    const found=findOrganizationPath(id,node.children,next);
    if(found)return found;
  }
  return null;
}
function organizationPath(id:string,nodes:OrganizationNode[]):string[]{return findOrganizationPath(id,nodes,[])??[];}
function validateAssignments(assignments: HireDraftRequest['assignments'],nodes:OrganizationNode[]): void {
  if (assignments.filter((item) => item.kind === 'primary').length !== 1) {
    throw new BadRequestException('Требуется ровно одно основное назначение');
  }
  for (const item of assignments) {
    if (!position(item.positionId,nodes)) throw new BadRequestException('Должность отсутствует в утверждённой схеме');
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
  constructor(private readonly db: DatabaseService, private readonly access: AccessService,
    private readonly organization:OrganizationService) {}

  async birthdays(user: AuthUser): Promise<Birthdays> {
    const context = await this.access.context(user);
    const todayResult = await this.db.pool.query<{today:string}>(
      "SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS today");
    const today = todayResult.rows[0]!.today;
    const result = await this.db.pool.query<{
      id:string;full_name:string;birth_date:string;birth_month_day:string;position_ids:string[];
    }>(`SELECT e.id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name,
      e.birth_date::text,to_char(e.birth_date,'MM-DD') AS birth_month_day,
      coalesce(array_agg(DISTINCT a.position_id) FILTER (WHERE a.position_id IS NOT NULL
        AND a.status='active'),'{}') AS position_ids
      FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
      WHERE e.status IN ('active','on_leave','suspended') AND e.birth_date IS NOT NULL
      GROUP BY e.id ORDER BY e.last_name,e.first_name,e.id`);
    const items = result.rows.filter((row) =>
      this.access.canView(context,'work',row.position_ids) &&
      this.access.canView(context,'personal',row.position_ids))
      .map((row) => ({id:row.id,fullName:row.full_name,birthDate:row.birth_date,birthMonthDay:row.birth_month_day,
        ...nextBirthday(row.birth_month_day,today)}))
      .sort((left,right) => left.daysUntil-right.daysUntil ||
        left.fullName.localeCompare(right.fullName,'ru') || left.id.localeCompare(right.id));
    return {today,items};
  }

  private async lockEmployee(client:import('pg').PoolClient,employeeId:string):Promise<void> {
    await client.query('SELECT pg_advisory_xact_lock(19802617,hashtext($1::text))',[employeeId]);
  }

  private async assertNoOpenChange(client:import('pg').PoolClient,employeeId:string,
    types:string[]):Promise<void> {
    const pending=await client.query(`SELECT type FROM personnel_change_drafts
      WHERE employee_id=$1 AND type=ANY($2::text[]) AND status IN ('draft','pending_approval','approved') LIMIT 1`,
    [employeeId,types]);
    if (pending.rowCount) throw new ConflictException('Сначала завершите открытый кадровый проект сотрудника');
  }

  async list(limit: number, offset: number, user: AuthUser, primaryFilter:EmployeePrimaryFilter='all'): Promise<EmployeeList> {
    const access = await this.access.context(user);
    const result = await this.db.pool.query<{
      id: string; full_name: string; status: EmployeeList['items'][number]['status']; primary_position_name: string | null;
      total_fte: string; secondary_count: string; position_ids: string[]; photo_document_id:string|null;
      has_active_primary:boolean;has_planned_primary:boolean;
    }>(`SELECT e.id, concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name, e.status,
      coalesce(
        max(coalesce(current_position.name,a.position_name)) FILTER (WHERE a.kind='primary' AND a.status='active'),
        max(coalesce(current_position.name,a.position_name)) FILTER (WHERE a.kind='primary' AND a.status='planned'
          AND appointment_draft.type IN ('hire','assign_primary','transfer_primary')
          AND appointment_draft.status IN ('draft','pending_approval','approved')),
        (array_agg(coalesce(current_position.name,a.position_name) ORDER BY a.effective_from DESC,a.id DESC)
          FILTER (WHERE e.status='terminated' AND a.kind='primary' AND a.status='ended'))[1],
        incomplete.source_position_name
      ) AS primary_position_name,
      coalesce(sum(a.fte) FILTER (WHERE a.status='active'),peak.total_fte,0)::text AS total_fte,
      (CASE WHEN e.status='candidate'
        THEN count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='planned')
        ELSE count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='active') END)::text AS secondary_count,
      coalesce(array_remove(array_agg(a.position_id) FILTER (WHERE a.status='active'
        OR (a.status='planned' AND appointment_draft.type='hire' AND appointment_draft.status<>'rejected')
        OR (e.status='terminated' AND a.status='ended')),NULL),ARRAY[]::text[]) AS position_ids,
      coalesce(bool_or(a.kind='primary' AND a.status='active'),false) AS has_active_primary,
      coalesce(bool_or(a.kind='primary' AND a.status='planned'
        AND appointment_draft.type IN ('hire','assign_primary','transfer_primary')
        AND appointment_draft.status IN ('draft','pending_approval','approved')),false) AS has_planned_primary,
      photo.id AS photo_document_id
      FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
      LEFT JOIN organization_nodes current_position ON current_position.id=a.position_id
      LEFT JOIN legacy_incomplete_employees incomplete ON incomplete.employee_id=e.id AND incomplete.completed_at IS NULL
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
      LEFT JOIN LATERAL (
        SELECT d.id FROM employee_documents d
        WHERE d.employee_id=e.id AND d.document_type='photo' AND d.status='clean'
        ORDER BY d.created_at DESC,d.id DESC LIMIT 1
      ) photo ON true
      GROUP BY e.id,peak.total_fte,incomplete.source_position_name,photo.id ORDER BY e.last_name,e.first_name,e.id`);
    const visible = result.rows.filter((row) => this.access.canView(access,'work',row.position_ids,false,
      !(row.status==='terminated' && user.role==='department_manager')));
    const isCurrentWithoutPrimary=(row:typeof visible[number])=>
      ['active','on_leave','suspended'].includes(row.status)&&!row.has_active_primary;
    const isCurrentPendingPrimary=(row:typeof visible[number])=>isCurrentWithoutPrimary(row)&&row.has_planned_primary;
    const isCurrentUnassigned=(row:typeof visible[number])=>isCurrentWithoutPrimary(row)&&!row.has_planned_primary;
    const filtered=primaryFilter==='missing'?visible.filter(isCurrentWithoutPrimary):
      primaryFilter==='unassigned'?visible.filter(isCurrentUnassigned):
        primaryFilter==='pending'?visible.filter(isCurrentPendingPrimary):visible;
    return { items: filtered.slice(offset,offset+limit).map((r) => ({ id: r.id, fullName: r.full_name, status: r.status,
      primaryPositionName: r.primary_position_name, totalFte: Number(r.total_fte), secondaryCount: Number(r.secondary_count),
      primaryAssignmentState:r.has_active_primary?'active':r.has_planned_primary?'planned':r.status==='terminated'?'ended':'missing',
      photo:r.photo_document_id?{documentId:r.photo_document_id,url:`/api/v1/employees/${r.id}/documents/photo`}:null })),
      total: filtered.length, limit, offset,
      audit:{
        currentWithoutPrimary:visible.filter(isCurrentWithoutPrimary).length,
        currentUnassigned:visible.filter(isCurrentUnassigned).length,
        currentPendingPrimary:visible.filter(isCurrentPendingPrimary).length,
      } };
  }

  async detail(id: string, user: AuthUser): Promise<EmployeeDetail> {
    const result = await this.db.pool.query<{
      id:string;last_name:string;first_name:string;middle_name:string|null;full_name:string;
      status:EmployeeDetail['employee']['status'];birth_date:string;
      inn_ciphertext: string | null; passport_series_ciphertext: string | null; passport_number_ciphertext: string | null;
      last_name_tg:string|null;first_name_tg:string|null;middle_name_tg:string|null;position_name_tg:string|null;
      phone_office:string|null;phone_short:string|null;work_email:string|null;work_city:string|null;work_office:string|null;
      contract_until:string|null;badge_issue_date:string|null;badge_valid_until:string|null;
      birth_place_ciphertext:string|null;phone_mobile_ciphertext:string|null;phone_mobile2_ciphertext:string|null;
      telegram_ciphertext:string|null;address_ciphertext:string|null;sin_ciphertext:string|null;
      children_ciphertext:string|null;driver_license_ciphertext:string|null;marital_status:string|null;military_duty:boolean|null;
      source_department_name:string|null;source_position_name:string|null;source_photo_path:string|null;
      source_hire_date:string|null;source_employment_status:string|null;missing_fields:string[]|null;
    }>(`SELECT e.id,e.last_name,e.first_name,e.middle_name,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name,e.status,
      e.birth_date::text,e.inn_ciphertext,e.passport_series_ciphertext,e.passport_number_ciphertext,
      p.last_name_tg,p.first_name_tg,p.middle_name_tg,p.position_name_tg,p.phone_office,p.phone_short,p.work_email,
      p.work_city,p.work_office,p.contract_until::text,p.badge_issue_date::text,p.badge_valid_until::text,
      p.birth_place_ciphertext,p.phone_mobile_ciphertext,p.phone_mobile2_ciphertext,p.telegram_ciphertext,
      p.address_ciphertext,p.sin_ciphertext,p.children_ciphertext,p.driver_license_ciphertext,p.marital_status,p.military_duty,
      incomplete.source_department_name,incomplete.source_position_name,incomplete.source_photo_path,
      incomplete.source_hire_date::text,incomplete.source_employment_status,incomplete.missing_fields
      FROM employees e LEFT JOIN employee_profiles p ON p.employee_id=e.id
      LEFT JOIN legacy_incomplete_employees incomplete ON incomplete.employee_id=e.id AND incomplete.completed_at IS NULL
      WHERE e.id=$1`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Сотрудник не найден');
    const appointments = await this.db.pool.query<{id:string;kind:'primary'|'secondary';position_id:string;position_name:string;
      fte:string;effective_from:string;effective_to:string|null;status:'planned'|'active'|'ended'|'cancelled'}>(
      `SELECT a.id,a.kind,a.position_id,coalesce(n.name,a.position_name) AS position_name,
        a.fte::text,a.effective_from::text,a.effective_to::text,a.status
       FROM appointments a JOIN personnel_change_drafts d ON d.id=a.draft_id
       LEFT JOIN organization_nodes n ON n.id=a.position_id
       WHERE a.employee_id=$1 AND (a.status IN ('active','ended')
         OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected'))
       ORDER BY a.effective_from,a.kind`, [id]);
    const access = await this.access.context(user);
    const accessPositions=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE a.employee_id=$1
        AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
          OR ($2::boolean AND a.status='ended'))`,[id,row.status==='terminated']);
    const ids=accessPositions.rows.map((appointment)=>appointment.position_id);
    const managerScope=!(user.role==='department_manager' && row.status==='terminated');
    if (!this.access.canView(access,'work',ids,false,managerScope)) throw new ForbiddenException('Нет доступа к карточке');
    const personal=this.access.canView(access,'personal',ids,false,managerScope);
    const sensitive=this.access.canView(access,'sensitive',ids,false,managerScope);
    const [updateProfile,manageDocuments,photo]=await Promise.all([
      this.access.canPerform(user,'employee_profile.update'),this.access.canPerform(user,'employee_documents.manage'),
      this.db.pool.query<{id:string}>(`SELECT id FROM employee_documents
        WHERE employee_id=$1 AND document_type='photo' AND status='clean'
        ORDER BY created_at DESC,id DESC LIMIT 1`,[id]),
    ]);
    const piiKey=getConfig().piiKey;
    const inn=sensitive ? decryptPii(piiKey,id,'inn',row.inn_ciphertext) : null;
    const passportSeries=sensitive ? decryptPii(piiKey,id,'passport_series',row.passport_series_ciphertext) : null;
    const passportNumber=sensitive ? decryptPii(piiKey,id,'passport_number',row.passport_number_ciphertext) : null;
    if (sensitive) await this.access.auditSensitiveView(user.id,id);
    const fullNameTg=[row.last_name_tg,row.first_name_tg,row.middle_name_tg].filter(Boolean).join(' ')||null;
    const structure=await this.organization.tree();
    return { employee: { id:row.id,fullName:row.full_name,lastName:row.last_name,firstName:row.first_name,
      middleName:row.middle_name,status:row.status,birthDate:personal ? row.birth_date : null,
      inn,passportSeries,passportNumber }, visibility:{personal,sensitive}, profile:{fullNameTg,
      nameTg:{lastName:row.last_name_tg,firstName:row.first_name_tg,middleName:row.middle_name_tg},work:{
        positionNameTg:row.position_name_tg,phoneOffice:row.phone_office,phoneShort:row.phone_short,email:row.work_email,
        city:row.work_city,office:row.work_office,contractUntil:row.contract_until,
      },personal:{
        birthPlace:personal?decryptPii(piiKey,id,'birth_place',row.birth_place_ciphertext):null,
        phoneMobile:personal?decryptPii(piiKey,id,'phone_mobile',row.phone_mobile_ciphertext):null,
        phoneMobile2:personal?decryptPii(piiKey,id,'phone_mobile2',row.phone_mobile2_ciphertext):null,
        telegram:personal?decryptPii(piiKey,id,'telegram',row.telegram_ciphertext):null,
        address:personal?decryptPii(piiKey,id,'address',row.address_ciphertext):null,
        maritalStatus:personal?row.marital_status:null,
        children:personal?decryptPii(piiKey,id,'children',row.children_ciphertext):null,
      },restricted:{
        sin:sensitive?decryptPii(piiKey,id,'sin',row.sin_ciphertext):null,
        militaryDuty:sensitive?row.military_duty:null,
        driverLicense:sensitive?decryptPii(piiKey,id,'driver_license',row.driver_license_ciphertext):null,
        badgeIssueDate:sensitive?row.badge_issue_date:null,badgeValidUntil:sensitive?row.badge_valid_until:null,
      }},actions:{updateProfile,manageDocuments},photo:photo.rows[0]
        ?{documentId:photo.rows[0].id,url:`/api/v1/employees/${id}/documents/photo`}:null,
      legacyIncomplete:row.missing_fields?{departmentName:row.source_department_name,positionName:row.source_position_name,
        photoPath:row.source_photo_path,hireDate:row.source_hire_date,employmentStatus:row.source_employment_status,
        missingFields:row.missing_fields}:null,
      assignments: appointments.rows.map((a) => ({ id:a.id, kind:a.kind, positionId:a.position_id,
        positionName:a.position_name,organizationPath:organizationPath(a.position_id,structure.roots), fte:Number(a.fte), effectiveFrom:a.effective_from,
        effectiveTo:a.effective_to, status:a.status })) };
  }

  async updateProfile(id:string,input:UpdateEmployeeProfileRequest,user:AuthUser):Promise<void> {
    await this.access.assertCanPerform(user,'employee_profile.update','Нет права редактировать карточку сотрудника');
    const employee=await this.db.pool.query<{status:EmployeeDetail['employee']['status'];inn_ciphertext:string|null;
      passport_series_ciphertext:string|null;passport_number_ciphertext:string|null}>(`SELECT status,inn_ciphertext,
      passport_series_ciphertext,passport_number_ciphertext FROM employees WHERE id=$1`,[id]);
    const current=employee.rows[0];if(!current)throw new NotFoundException('Сотрудник не найден');
    const positions=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE a.employee_id=$1 AND
      (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
        OR ($2::boolean AND a.status='ended'))`,[id,current.status==='terminated']);
    const context=await this.access.context(user);const ids=positions.rows.map((row)=>row.position_id);
    const managerScope=!(user.role==='department_manager'&&current.status==='terminated');
    if(!this.access.canView(context,'work',ids,false,managerScope))throw new ForbiddenException('Нет доступа к карточке');
    const personal=this.access.canView(context,'personal',ids,false,managerScope);
    const sensitive=this.access.canView(context,'sensitive',ids,false,managerScope);
    if(!personal&&(input.employee.birthDate!==undefined||input.profile.personal!==undefined))
      throw new ForbiddenException('Нет доступа к изменению личных данных');
    if(!sensitive&&(input.employee.inn!==undefined||input.employee.passportSeries!==undefined||
      input.employee.passportNumber!==undefined||input.profile.restricted!==undefined))
      throw new ForbiddenException('Нет доступа к изменению данных ограниченного доступа');
    if(input.profile.restricted?.badgeIssueDate&&input.profile.restricted.badgeValidUntil&&
      input.profile.restricted.badgeValidUntil<input.profile.restricted.badgeIssueDate)
      throw new BadRequestException('Срок удостоверения не может завершаться раньше даты выдачи');

    const piiKey=getConfig().piiKey;const client=await this.db.pool.connect();
    const value=(inputValue:string|null|undefined)=>inputValue===undefined?undefined:clean(inputValue??undefined);
    const ciphertext=(field:Parameters<typeof encryptPii>[2],inputValue:string|null|undefined)=>{
      const normalized=value(inputValue);return normalized===undefined?undefined:normalized===null?null:encryptPii(piiKey,id,field,normalized);
    };
    try {
      await client.query('BEGIN');await this.lockEmployee(client,id);
      const previousProfile=await client.query<{work_city:string|null;work_office:string|null;marital_status:string|null;driver_license_ciphertext:string|null}>(
        'SELECT work_city,work_office,marital_status,driver_license_ciphertext FROM employee_profiles WHERE employee_id=$1 FOR UPDATE',[id]);
      const previous=previousProfile.rows[0];
      const selectedValue=async(category:'city'|'office'|'marital_status'|'driver_license_category',candidate:string|null|undefined,currentValue:string|null):Promise<string|null>=>{
        const next=value(candidate);if(next===undefined||next===null)return next??null;
        if(next===currentValue)return next;
        const found=await client.query<{code:string;name_ru:string}>(`SELECT code,name_ru FROM hr_reference_entries
          WHERE category=$1 AND is_active=true AND (code=$2 OR name_ru=$2) LIMIT 1`,[category,next]);
        if(!found.rowCount)throw new BadRequestException(`Выберите действующее значение из справочника: ${category}`);
        return category==='city'||category==='office'?found.rows[0]!.name_ru:found.rows[0]!.code;
      };
      const workCity=await selectedValue('city',input.profile.workCity,previous?.work_city??null);
      const workOffice=await selectedValue('office',input.profile.workOffice,previous?.work_office??null);
      const maritalStatus=input.profile.personal?await selectedValue('marital_status',input.profile.personal.maritalStatus,previous?.marital_status??null):null;
      const currentLicense=previous?.driver_license_ciphertext?decryptPii(piiKey,id,'driver_license',previous.driver_license_ciphertext):null;
      const driverLicense=input.profile.restricted?await selectedValue('driver_license_category',input.profile.restricted.driverLicense,currentLicense):null;
      const currentInn=decryptPii(piiKey,id,'inn',current.inn_ciphertext);
      const currentPassportSeries=decryptPii(piiKey,id,'passport_series',current.passport_series_ciphertext);
      const currentPassportNumber=decryptPii(piiKey,id,'passport_number',current.passport_number_ciphertext);
      const inn=value(input.employee.inn)??(input.employee.inn===null?null:currentInn);
      const passportSeries=value(input.employee.passportSeries)??(input.employee.passportSeries===null?null:currentPassportSeries);
      const passportNumber=value(input.employee.passportNumber)??(input.employee.passportNumber===null?null:currentPassportNumber);
      if(Boolean(passportSeries)!==Boolean(passportNumber))throw new BadRequestException('Серия и номер паспорта указываются вместе');
      const passportKey=passportSeries&&passportNumber
        ?`${passportSeries.toLocaleUpperCase('ru').replace(/\s/g,'')}:${passportNumber.replace(/\s/g,'')}`:null;
      await client.query(`UPDATE employees SET last_name=$2,first_name=$3,middle_name=$4,
        birth_date=coalesce($5::date,birth_date),name_key=$6,
        inn_ciphertext=$7,inn_lookup=$8,passport_series_ciphertext=$9,passport_number_ciphertext=$10,
        passport_lookup=$11 WHERE id=$1`,[id,input.employee.lastName,input.employee.firstName,value(input.employee.middleName),
        input.employee.birthDate??null,[input.employee.lastName,input.employee.firstName,value(input.employee.middleName)??'']
          .join(' ').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru'),
        inn?encryptPii(piiKey,id,'inn',inn):null,inn?piiLookup(piiKey,'inn',inn):null,
        passportSeries?encryptPii(piiKey,id,'passport_series',passportSeries):null,
        passportNumber?encryptPii(piiKey,id,'passport_number',passportNumber):null,
        passportKey?piiLookup(piiKey,'passport',passportKey):null]);
      await client.query(`INSERT INTO employee_profiles (employee_id,last_name_tg,first_name_tg,middle_name_tg,
        position_name_tg,phone_office,phone_short,work_email,work_city,work_office,contract_until,
        birth_place_ciphertext,phone_mobile_ciphertext,phone_mobile2_ciphertext,telegram_ciphertext,address_ciphertext,
        marital_status,children_ciphertext,sin_ciphertext,military_duty,driver_license_ciphertext,badge_issue_date,
        badge_valid_until,source_system,source_payload_sha256,updated_at,updated_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
          'manual',NULL,now(),$24)
        ON CONFLICT (employee_id) DO UPDATE SET last_name_tg=EXCLUDED.last_name_tg,first_name_tg=EXCLUDED.first_name_tg,
          middle_name_tg=EXCLUDED.middle_name_tg,position_name_tg=EXCLUDED.position_name_tg,
          phone_office=EXCLUDED.phone_office,phone_short=EXCLUDED.phone_short,work_email=EXCLUDED.work_email,
          work_city=EXCLUDED.work_city,work_office=EXCLUDED.work_office,contract_until=EXCLUDED.contract_until,
        birth_place_ciphertext=CASE WHEN $25 THEN EXCLUDED.birth_place_ciphertext ELSE employee_profiles.birth_place_ciphertext END,
          phone_mobile_ciphertext=CASE WHEN $25 THEN EXCLUDED.phone_mobile_ciphertext ELSE employee_profiles.phone_mobile_ciphertext END,
          phone_mobile2_ciphertext=CASE WHEN $25 THEN EXCLUDED.phone_mobile2_ciphertext ELSE employee_profiles.phone_mobile2_ciphertext END,
          telegram_ciphertext=CASE WHEN $25 THEN EXCLUDED.telegram_ciphertext ELSE employee_profiles.telegram_ciphertext END,
          address_ciphertext=CASE WHEN $25 THEN EXCLUDED.address_ciphertext ELSE employee_profiles.address_ciphertext END,
          marital_status=CASE WHEN $25 THEN EXCLUDED.marital_status ELSE employee_profiles.marital_status END,
          children_ciphertext=CASE WHEN $25 THEN EXCLUDED.children_ciphertext ELSE employee_profiles.children_ciphertext END,
          sin_ciphertext=CASE WHEN $26 THEN EXCLUDED.sin_ciphertext ELSE employee_profiles.sin_ciphertext END,
          military_duty=CASE WHEN $26 THEN EXCLUDED.military_duty ELSE employee_profiles.military_duty END,
          driver_license_ciphertext=CASE WHEN $26 THEN EXCLUDED.driver_license_ciphertext ELSE employee_profiles.driver_license_ciphertext END,
          badge_issue_date=CASE WHEN $26 THEN EXCLUDED.badge_issue_date ELSE employee_profiles.badge_issue_date END,
          badge_valid_until=CASE WHEN $26 THEN EXCLUDED.badge_valid_until ELSE employee_profiles.badge_valid_until END,
          source_system='manual',source_payload_sha256=NULL,updated_at=now(),updated_by=EXCLUDED.updated_by`,[
        id,value(input.profile.lastNameTg),value(input.profile.firstNameTg),value(input.profile.middleNameTg),
        value(input.profile.positionNameTg),value(input.profile.phoneOffice),value(input.profile.phoneShort),
        value(input.profile.workEmail),workCity,workOffice,input.profile.contractUntil,
        ciphertext('birth_place',input.profile.personal?.birthPlace),ciphertext('phone_mobile',input.profile.personal?.phoneMobile),
        ciphertext('phone_mobile2',input.profile.personal?.phoneMobile2),ciphertext('telegram',input.profile.personal?.telegram),
        ciphertext('address',input.profile.personal?.address),maritalStatus,
        ciphertext('children',input.profile.personal?.children),ciphertext('sin',input.profile.restricted?.sin),
        input.profile.restricted?.militaryDuty,ciphertext('driver_license',driverLicense),
        input.profile.restricted?.badgeIssueDate,input.profile.restricted?.badgeValidUntil,user.id,
        input.profile.personal!==undefined,input.profile.restricted!==undefined]);
      const changed=['employee.lastName','employee.firstName','employee.middleName','profile.work',
        ...(personal?['employee.birthDate','profile.personal']:[]),...(sensitive?['employee.identity','profile.restricted']:[])];
      await client.query(`INSERT INTO employee_profile_audit_events
        (employee_id,actor_id,event_type,changed_fields,source_system,reference)
        VALUES ($1,$2,'profile_updated',$3,'manual',$4)`,[id,user.id,changed,input.reason]);
      await client.query('COMMIT');
    } catch(error:unknown) {
      await client.query('ROLLBACK');
      if((error as {code?:string}).code==='23505')throw new ConflictException('ИНН или паспорт уже закреплён за другим сотрудником');
      throw error;
    } finally {client.release();}
  }

  async appointmentHistory(id:string,date:string,user:AuthUser,recordedAt?:string):Promise<AppointmentHistory> {
    const employee=await this.db.pool.query<{status:EmployeeDetail['employee']['status']}>(
      'SELECT status FROM employees WHERE id=$1',[id]);
    if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
    const accessPositions=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE a.employee_id=$1
        AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
          OR ($2::boolean AND a.status='ended'))`,[id,employee.rows[0]!.status==='terminated']);
    const access=await this.access.context(user);
    const managerScope=!(user.role==='department_manager' && employee.rows[0]!.status==='terminated');
    if (!this.access.canView(access,'work',accessPositions.rows.map((row)=>row.position_id),false,managerScope)) {
      throw new ForbiddenException('Нет доступа к карточке');
    }
    if (recordedAt && user.role!=='platform_admin') {
      throw new ForbiddenException('История на момент учёта доступна администратору');
    }
    type HistoryRow={id:string;kind:'primary'|'secondary';position_id:string;position_name:string;
      fte:string;effective_from:string;effective_to:string|null};
    const result=recordedAt
      ?await this.db.pool.query<HistoryRow>(`WITH recorded_state AS (
          SELECT DISTINCT ON (appointment_id) appointment_id AS id,kind,position_id,position_name,fte,
            effective_from,effective_to,status
          FROM appointment_state_events
          WHERE employee_id=$1 AND recorded_at<=$3::timestamptz
          ORDER BY appointment_id,recorded_at DESC,event_id DESC
        )
        SELECT id,kind,position_id,position_name,fte::text,effective_from::text,effective_to::text
        FROM recorded_state WHERE status IN ('active','ended') AND effective_from<=$2::date
          AND (effective_to IS NULL OR effective_to>=$2::date)
        ORDER BY CASE kind WHEN 'primary' THEN 0 ELSE 1 END,effective_from DESC,id`,[id,date,recordedAt])
      :await this.db.pool.query<HistoryRow>(`SELECT id,kind,position_id,position_name,fte::text,
          effective_from::text,effective_to::text FROM appointments
        WHERE employee_id=$1 AND status IN ('active','ended') AND effective_from<=$2::date
          AND (effective_to IS NULL OR effective_to>=$2::date)
        ORDER BY CASE kind WHEN 'primary' THEN 0 ELSE 1 END,effective_from DESC,id`,[id,date]);
    const latestPrimary=result.rows.find((row)=>row.kind==='primary');
    const visible=result.rows.filter((row)=>row.kind==='secondary' || row.id===latestPrimary?.id);
    const items=visible.map((row)=>({id:row.id,kind:row.kind,positionId:row.position_id,
      positionName:row.position_name,fte:Number(row.fte),effectiveFrom:row.effective_from,effectiveTo:row.effective_to}));
    const totalFte=Math.round(items.reduce((sum,item)=>sum+item.fte,0)*100)/100;
    return {employeeId:id,asOf:date,recordedAt:recordedAt ?? null,items,totalFte,
      primaryCount:items.filter((item)=>item.kind==='primary').length,
      secondaryCount:items.filter((item)=>item.kind==='secondary').length};
  }

  async createHireDraft(input: HireDraftRequest, userId: string): Promise<HireDraftResponse> {
    const structure=await this.organization.tree();
    validateAssignments(input.assignments,structure.roots);
    for(const assignment of input.assignments){
      await this.organization.assertPositionAssignable(assignment.positionId,assignment.effectiveFrom);
    }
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
        [randomUUID(),employeeId,draftId,a.kind,a.positionId,position(a.positionId,structure.roots)!.name,approvedStructure.snapshotVersion,a.fte,a.effectiveFrom,a.effectiveTo ?? null,userId]);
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
    await this.access.assertCanCreateDraft(user,[appointment.position_id],true);
    const draftId=randomUUID();
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await this.lockEmployee(client,employeeId);
      await this.assertNoOpenChange(client,employeeId,['terminate_employee']);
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
    const destination=await this.organization.findPosition(input.positionId);
    if (!destination) throw new BadRequestException('Новая должность отсутствует в утверждённой схеме');
    await this.organization.assertPositionAssignable(input.positionId,input.effectiveDate);
    if (Math.abs(Math.round(input.fte*100)-input.fte*100)>1e-8) {
      throw new BadRequestException('Доля ставки задаётся с точностью до 0,01');
    }
    const target=await this.db.pool.query<{employee_id:string;kind:string;status:string;effective_from:string;
      effective_to:string|null;position_id:string;fte:string}>(`SELECT employee_id,kind,status,effective_from::text,
      effective_to::text,position_id,fte::text FROM appointments WHERE id=$1`,[appointmentId]);
    const current=target.rows[0];
    if (!current || current.employee_id!==employeeId) throw new NotFoundException('Основное назначение не найдено');
    await this.access.assertCanCreateDraft(user,[current.position_id,input.positionId],true);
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
      await this.lockEmployee(client,employeeId);
      await this.assertNoOpenChange(client,employeeId,['terminate_employee']);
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

  async createAssignPrimaryDraft(employeeId:string,input:AssignPrimaryDraftRequest,user:AuthUser):Promise<HireDraftResponse> {
    const destination=await this.organization.findPosition(input.positionId);
    if (!destination) throw new BadRequestException('Должность отсутствует в утверждённой схеме');
    await this.organization.assertPositionAssignable(input.positionId,input.effectiveDate);
    if (Math.abs(Math.round(input.fte*100)-input.fte*100)>1e-8) {
      throw new BadRequestException('Доля ставки задаётся с точностью до 0,01');
    }
    await this.access.assertCanCreateDraft(user,[input.positionId],true);
    const draftId=randomUUID();
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await this.lockEmployee(client,employeeId);
      const employee=await client.query<{status:string}>('SELECT status FROM employees WHERE id=$1 FOR UPDATE',[employeeId]);
      if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
      if (!['active','on_leave','suspended'].includes(employee.rows[0]!.status)) {
        throw new ConflictException('Назначить должность можно только действующему сотруднику');
      }
      await this.assertNoOpenChange(client,employeeId,['assign_primary','transfer_primary','terminate_employee']);
      const appointments=await client.query<{kind:'primary'|'secondary';status:string;fte:string;
        effective_from:string;effective_to:string|null}>(`SELECT kind,status,fte::text,effective_from::text,effective_to::text
        FROM appointments WHERE employee_id=$1 AND status<>'cancelled'
          AND (effective_to IS NULL OR effective_to >= $2) FOR UPDATE`,[employeeId,input.effectiveDate]);
      const primary=appointments.rows.find((item)=>item.kind==='primary'
        && item.effective_from<=input.effectiveDate && (!item.effective_to || item.effective_to>=input.effectiveDate));
      if (primary) throw new ConflictException('У сотрудника уже есть основная должность; оформите перевод');
      const dates=new Set([input.effectiveDate,...appointments.rows
        .filter((item)=>item.effective_from>=input.effectiveDate).map((item)=>item.effective_from)]);
      for (const date of dates) {
        const overlapping=appointments.rows.filter((item)=>item.effective_from<=date && (!item.effective_to || item.effective_to>=date));
        if (overlapping.some((item)=>item.kind==='primary')) {
          throw new ConflictException('На выбранный период уже запланирована основная должность');
        }
        const total=Math.round(input.fte*100)+overlapping.reduce((sum,item)=>sum+Math.round(Number(item.fte)*100),0);
        if (total>200) throw new BadRequestException('После назначения суммарная занятость превысит 2,0 ставки');
      }
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at)
        VALUES ($1,$2,'assign_primary','draft',$3,$4,$5,$6,$6::date::timestamp AT TIME ZONE 'Asia/Dushanbe')`,
      [draftId,employeeId,input.basis,approvedStructure.snapshotVersion,user.id,input.effectiveDate]);
      await client.query(`INSERT INTO appointments
        (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
        VALUES ($1,$2,$3,'primary',$4,$5,$6,$7,$8,'planned',$9)`,
      [randomUUID(),employeeId,draftId,input.positionId,destination.name,approvedStructure.snapshotVersion,
        input.fte,input.effectiveDate,user.id]);
      await client.query("INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'draft_created')",
        [draftId,user.id]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch(error) {
      await client.query('ROLLBACK');
      if ((error as {code?:string}).code==='23505') {
        throw new ConflictException('Для сотрудника уже есть открытый проект назначения');
      }
      throw error;
    } finally { client.release(); }
  }

  async createTerminationDraft(employeeId:string,input:TerminateEmployeeDraftRequest,
    user:AuthUser):Promise<HireDraftResponse> {
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await this.lockEmployee(client,employeeId);
      const employee=await client.query<{status:string}>(
        'SELECT status FROM employees WHERE id=$1 FOR UPDATE',[employeeId]);
      if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
      const scopedAppointments=await client.query<{id:string;kind:string;position_id:string;status:string;
        effective_from:string;effective_to:string|null}>(`SELECT id,kind,position_id,status,
        effective_from::text,effective_to::text FROM appointments
        WHERE employee_id=$1 AND status IN ('active','planned','ended') ORDER BY effective_from DESC,id FOR UPDATE`,
      [employeeId]);
      const currentScope=scopedAppointments.rows.filter((appointment)=>
        appointment.status==='active' || appointment.status==='planned');
      const accessScope=currentScope.length ? currentScope : scopedAppointments.rows.filter((appointment)=>
        appointment.status==='ended');
      if (!accessScope.length) await this.access.assertCanCreateDraft(user,[],true);
      for (const appointment of accessScope) await this.access.assertCanCreateDraft(user,[appointment.position_id],true);
      if (!['active','on_leave','suspended'].includes(employee.rows[0]!.status)) {
        throw new ConflictException('Уволить можно только сотрудника с действующими трудовыми отношениями');
      }
      const today=await client.query<{today:string}>(
        "SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS today");
      if (input.effectiveDate<today.rows[0]!.today) {
        throw new BadRequestException('Дата увольнения не может быть прошедшей');
      }
      await this.assertNoOpenChange(client,employeeId,['end_secondary','transfer_primary','terminate_employee']);
      const primary=currentScope.find((appointment)=>
        appointment.kind==='primary' && appointment.status==='active');
      if (!primary) throw new ConflictException('Действующая основная должность не найдена');
      if (input.effectiveDate<primary.effective_from ||
        (primary.effective_to && input.effectiveDate>=primary.effective_to)) {
        throw new BadRequestException('Дата увольнения вне периода основной должности');
      }
      const draftId=randomUUID();
      await client.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at)
        VALUES ($1,$2,'terminate_employee','draft',$3,$4,$5,$6,
          ($6::date + time '23:59:59') AT TIME ZONE 'Asia/Dushanbe')`,
      [draftId,employeeId,input.basis,approvedStructure.snapshotVersion,user.id,input.effectiveDate]);
      for (const appointment of currentScope) await client.query(
        `INSERT INTO personnel_change_draft_appointments (draft_id,appointment_id) VALUES ($1,$2)`,
        [draftId,appointment.id]);
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
        VALUES ($1,$2,'draft_created')`,[draftId,user.id]);
      await client.query('COMMIT');
      return {draftId,employeeId,status:'draft'};
    } catch(error) {
      await client.query('ROLLBACK');
      if ((error as {code?:string}).code==='23505') throw new ConflictException('Для сотрудника уже есть открытое увольнение');
      throw error;
    } finally { client.release(); }
  }
}
