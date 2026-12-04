import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
  OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { AuthUser, OrganizationNode, PersonnelDraftDetail, PersonnelDraftSummary } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { OrganizationService } from '../organization/organization.service';
import { AdminApprovalPolicyService } from '../admin-approval-policy/admin-approval-policy.service';
import { availableStaffingSlot,reconcileUnassignedAppointments } from '../staffing/staffing-capacity';

type DraftRow = { id:string;employee_id:string;employee_full_name:string;change_type:PersonnelDraftSummary['changeType'];
  status:PersonnelDraftSummary['status'];basis:string;effective_date:string;target_appointment_id:string|null;
  created_at:Date;order_number:string|null;order_date:string|null;rejection_reason:string|null };
type AssignmentRow = {id:string;kind:'primary'|'secondary';position_id:string;position_name:string;fte:string;
  effective_from:string;effective_to:string|null;status:'planned'|'active'|'ended'|'cancelled'};
type ReviewRow = {user_id:string;display_name:string;status:'pending'|'approved'|'rejected';reason:string|null};

function pathToPosition(id:string,nodes:OrganizationNode[],path:OrganizationNode[]=[]):OrganizationNode[]|null {
  for (const node of nodes) {
    const next=[...path,node];
    if (node.id===id) return node.kind==='position' ? next : null;
    const found=pathToPosition(id,node.children,next);
    if (found) return found;
  }
  return null;
}

@Injectable()
export class ApprovalService implements OnModuleInit, OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  constructor(private readonly db:DatabaseService,private readonly access:AccessService,
    private readonly organization:OrganizationService,private readonly policy:AdminApprovalPolicyService) {}

  onModuleInit():void {
    if (!getConfig().backgroundJobsEnabled) return;
    void this.runDueApplication().catch((error)=>process.stderr.write(`Due personnel application failed: ${error instanceof Error ? error.message : 'unknown'}\n`));
    this.timer=setInterval(()=>{ void this.runDueApplication().catch((error)=>process.stderr.write(
      `Due personnel application failed: ${error instanceof Error ? error.message : 'unknown'}\n`)); },60_000);
    this.timer.unref();
  }
  onModuleDestroy():void { if (this.timer) clearInterval(this.timer); }

  async runDueApplication(nowOverride?:string):Promise<void>{
    try{
      await this.applyDue(nowOverride);
    }catch(error){
      const errorCode=error instanceof Error?error.name.slice(0,100):'UnknownError';
      const incident=await this.db.pool.query<{id:string;attempt_count:number}>(`INSERT INTO operational_incidents
        (incident_key,source_type,severity,title,summary,error_code,retry_mode,next_retry_at)
        VALUES ('personnel-application-scheduler','personnel_application','critical',
          'Кадровые изменения не применены','Утверждённые изменения сохранены и будут автоматически повторены через минуту.',
          $1,'automatic',now()+interval '1 minute')
        ON CONFLICT(incident_key) DO UPDATE SET status='open',severity='critical',error_code=EXCLUDED.error_code,
          attempt_count=operational_incidents.attempt_count+1,last_occurred_at=now(),
          next_retry_at=now()+interval '1 minute',resolved_at=NULL,updated_at=now()
        RETURNING id::text,attempt_count`,[errorCode]);
      await this.db.pool.query(`INSERT INTO operational_incident_events(incident_id,event_type)
        VALUES ($1,$2)`,[incident.rows[0]!.id,incident.rows[0]!.attempt_count===1?'opened':'recurred']);
      throw error;
    }
    const resolved=await this.db.pool.query<{id:string}>(`UPDATE operational_incidents SET status='resolved',resolved_at=now(),
      next_retry_at=NULL,updated_at=now() WHERE incident_key='personnel-application-scheduler' AND status='open'
      RETURNING id::text`);
    if(resolved.rowCount)await this.db.pool.query(`INSERT INTO operational_incident_events(incident_id,event_type)
      VALUES ($1,'resolved')`,[resolved.rows[0]!.id]);
  }

  private async row(id:string,client?:PoolClient):Promise<DraftRow> {
    const result=await (client ?? this.db.pool).query<DraftRow>(`SELECT d.id,d.employee_id,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,
      d.type AS change_type,d.status,d.basis,d.effective_date::text,d.target_appointment_id,
      d.created_at,d.order_number,d.order_date::text,d.rejection_reason
      FROM personnel_change_drafts d JOIN employees e ON e.id=d.employee_id WHERE d.id=$1`,[id]);
    if (!result.rowCount) throw new NotFoundException('Кадровый проект не найден');
    return result.rows[0]!;
  }

  private async assignments(id:string,client?:PoolClient):Promise<AssignmentRow[]> {
    const result=await (client ?? this.db.pool).query<AssignmentRow>(`SELECT a.id,a.kind,a.position_id,
      coalesce(n.name,a.position_name) AS position_name,
      a.fte::text,a.effective_from::text,a.effective_to::text,a.status FROM personnel_change_drafts d
      JOIN appointments a ON a.draft_id=d.id
        OR (d.type IN ('end_secondary','transfer_primary') AND a.id=d.target_appointment_id)
        OR (d.type IN ('terminate_employee','contract_create') AND EXISTS (SELECT 1 FROM personnel_change_draft_appointments da
          WHERE da.draft_id=d.id AND da.appointment_id=a.id))
      LEFT JOIN organization_nodes n ON n.id=a.position_id
      WHERE d.id=$1 ORDER BY a.effective_from,a.kind,a.id`,[id]);
    return result.rows;
  }

  private async reviews(id:string,client?:PoolClient):Promise<ReviewRow[]> {
    const result=await (client ?? this.db.pool).query<ReviewRow>(`SELECT r.user_id,u.display_name,r.status,r.reason
      FROM draft_manager_reviews r JOIN users u ON u.id=r.user_id WHERE r.draft_id=$1 ORDER BY u.display_name,u.id`,[id]);
    return result.rows;
  }

  private async assertVisible(user:AuthUser,draft:DraftRow,assignments:AssignmentRow[],reviews:ReviewRow[]):Promise<void> {
    if (user.role==='department_manager' && !reviews.some((review)=>review.user_id===user.id)) {
      throw new ForbiddenException('Проект не назначен этому руководителю');
    }
    if (user.role==='general_director' && draft.status==='draft') throw new ForbiddenException('Проект ещё не отправлен на согласование');
    if (!['platform_admin','hr_admin','hr_specialist','general_director','department_manager'].includes(user.role)) {
      throw new ForbiddenException('Нет доступа к кадровому проекту');
    }
    // The director must always receive the decision record once HR has submitted it.
    if (user.role==='general_director') return;
    const context=await this.access.context(user);
    if (!this.access.canView(context,'work',assignments.map((assignment)=>assignment.position_id),
      user.role==='department_manager' && reviews.some((review)=>review.user_id===user.id))) {
      throw new ForbiddenException('Нет доступа к выбранной области');
    }
  }

  private summary(row:DraftRow,reviews:ReviewRow[]):PersonnelDraftSummary {
    return {id:row.id,employeeId:row.employee_id,employeeFullName:row.employee_full_name,
      changeType:row.change_type,status:row.status,effectiveDate:row.effective_date,
      targetAppointmentId:row.target_appointment_id,
      basis:row.basis,createdAt:row.created_at.toISOString(),
      managerApprovals:reviews.map((review)=>({userId:review.user_id,displayName:review.display_name,
        status:review.status,reason:review.reason})),
      readyForDirector:row.status==='pending_approval' && reviews.every((review)=>review.status!=='pending'),
      orderNumber:row.order_number,orderDate:row.order_date,rejectionReason:row.rejection_reason};
  }

  async detail(id:string,user:AuthUser):Promise<PersonnelDraftDetail> {
    const [row,assignments,reviews]=await Promise.all([this.row(id),this.assignments(id),this.reviews(id)]);
    await this.assertVisible(user,row,assignments,reviews);
    return {...this.summary(row,reviews),assignments:assignments.map((assignment)=>({id:assignment.id,
      kind:assignment.kind,positionId:assignment.position_id,positionName:assignment.position_name,
      fte:Number(assignment.fte),effectiveFrom:assignment.effective_from,effectiveTo:assignment.effective_to,
      status:assignment.status}))};
  }

  async list(user:AuthUser):Promise<{items:PersonnelDraftSummary[]}> {
    const ids=await this.db.pool.query<{id:string}>(
      'SELECT id FROM personnel_change_drafts ORDER BY created_at DESC,id DESC');
    const items:PersonnelDraftSummary[]=[];
    for (const {id} of ids.rows) {
      try { const detail=await this.detail(id,user); const {assignments:_,...summary}=detail; items.push(summary); }
      catch (error) { if (!(error instanceof ForbiddenException)) throw error; }
    }
    return {items};
  }

  async submit(id:string,user:AuthUser):Promise<PersonnelDraftDetail> {
    if (user.role!=='platform_admin' && user.role!=='hr_specialist' && user.role!=='hr_admin') {
      throw new ForbiddenException('Отправка доступна кадровику или системному администратору');
    }
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const locked=await client.query<{status:string;change_type:string}>(
        'SELECT status,type AS change_type FROM personnel_change_drafts WHERE id=$1 FOR UPDATE',[id]);
      if (!locked.rowCount) throw new NotFoundException('Кадровый проект не найден');
      if (locked.rows[0]!.status!=='draft') throw new ConflictException('Проект уже отправлен');
      const assignments=await this.assignments(id,client);
      for(const assignment of assignments.filter((item)=>item.status==='planned')){
        await this.organization.assertPositionAssignable(assignment.position_id,assignment.effective_from);
      }
      await this.access.assertCanCreateDraft(user,assignments.map((assignment)=>assignment.position_id),true);
      const structure=await this.organization.tree();
      const managerNodes=new Set<string>();
      const routeAssignments=locked.rows[0]!.change_type==='terminate_employee'
        ? assignments.filter((assignment)=>assignment.kind==='primary' && assignment.status==='active')
        : assignments;
      if (!routeAssignments.length) throw new ConflictException('Текущая основная должность недоступна');
      for (const assignment of routeAssignments) {
        const path=pathToPosition(assignment.position_id,structure.roots);
        if (!path) throw new BadRequestException('Должность отсутствует в утверждённой схеме');
        const parent=path.at(-2);
        if (parent && parent.id!=='ceo') managerNodes.add(parent.id);
      }
      const reviewers=new Set<string>();
      for (const nodeId of managerNodes) {
        const result=await client.query<{user_id:string;role:string}>(`SELECT u.id AS user_id,u.role
          FROM staffing_slots s JOIN appointments a ON a.staffing_slot_id=s.id AND a.status='active'
          JOIN users u ON u.employee_id=a.employee_id AND u.active=true
          WHERE s.position_id=$1 AND s.is_head=true AND s.status='active'
            AND a.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
            AND (a.effective_to IS NULL OR a.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
            AND s.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
            AND (s.effective_to IS NULL OR s.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
          ORDER BY u.id`,[nodeId]);
        // Руководитель ветки является промежуточным согласующим, но его отсутствие
        // не блокирует маршрут: по правилам TTL окончательное решение всё равно
        // принимает генеральный директор.
        if (result.rowCount===1 && result.rows[0]!.role==='department_manager') reviewers.add(result.rows[0]!.user_id);
      }
      for (const reviewer of reviewers) await client.query(
        'INSERT INTO draft_manager_reviews (draft_id,user_id) VALUES ($1,$2)',[id,reviewer]);
      await client.query("UPDATE personnel_change_drafts SET status='pending_approval',submitted_at=now() WHERE id=$1",[id]);
      await client.query("INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'draft_submitted')",[id,user.id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.detail(id,user);
  }

  async managerDecision(id:string,user:AuthUser,decision:'approve'|'reject',reason?:string):Promise<PersonnelDraftDetail> {
    if (user.role!=='department_manager') throw new ForbiddenException('Промежуточное согласование доступно руководителю');
    await this.detail(id,user);
    if (decision==='reject' && (!reason || reason.length<3)) throw new BadRequestException('Укажите причину отклонения');
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const draft=await client.query<{status:string}>(
        'SELECT status FROM personnel_change_drafts WHERE id=$1 FOR UPDATE',[id]);
      if (!draft.rowCount) throw new NotFoundException('Кадровый проект не найден');
      if (draft.rows[0]!.status!=='pending_approval') throw new ConflictException('Проект уже рассмотрен');
      const review=await client.query<{status:string}>(
        'SELECT status FROM draft_manager_reviews WHERE draft_id=$1 AND user_id=$2 FOR UPDATE',[id,user.id]);
      if (!review.rowCount) throw new ForbiddenException('Проект не назначен этому руководителю');
      if (review.rows[0]!.status!=='pending') throw new ConflictException('Решение уже записано');
      await client.query(`UPDATE draft_manager_reviews SET status=$3,decided_at=now(),reason=$4
        WHERE draft_id=$1 AND user_id=$2`,[id,user.id,decision==='approve'?'approved':'rejected',reason ?? null]);
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
        VALUES ($1,$2,$3)`,[id,user.id,decision==='approve'?'manager_approved':'manager_rejected']);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return this.detail(id,user);
  }

  async directorDecision(id:string,user:AuthUser,decision:'approve'|'reject',reason?:string,
    orderNumber?:string,orderDate?:string):Promise<PersonnelDraftDetail> {
    if (!await this.policy.canDecide(user)) throw new ForbiddenException('Окончательное решение принимает генеральный директор или администратор при включённой настройке');
    await this.detail(id,user);
    if (decision==='reject' && (!reason || reason.length<3)) throw new BadRequestException('Укажите причину отклонения');
    if (decision==='approve' && (!orderNumber || !orderDate)) throw new BadRequestException('Укажите номер и дату приказа');
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const draft=await client.query<{status:string;change_type:PersonnelDraftSummary['changeType']}>(
        'SELECT status,type AS change_type FROM personnel_change_drafts WHERE id=$1 FOR UPDATE',[id]);
      if (!draft.rowCount) throw new NotFoundException('Кадровый проект не найден');
      if (draft.rows[0]!.status!=='pending_approval') throw new ConflictException('Проект уже рассмотрен');
      const pending=await client.query("SELECT 1 FROM draft_manager_reviews WHERE draft_id=$1 AND status='pending' LIMIT 1",[id]);
      if (pending.rowCount && user.role!=='platform_admin') throw new ConflictException('Сначала нужны решения руководителей');
      const rejected=await client.query("SELECT 1 FROM draft_manager_reviews WHERE draft_id=$1 AND status='rejected' LIMIT 1",[id]);
      if (decision==='approve' && rejected.rowCount) throw new ConflictException('Руководитель отклонил проект; утверждение требует нового согласования');
      if(decision==='approve'){
        const assignments=await this.assignments(id,client);
        for(const assignment of assignments.filter((item)=>item.status==='planned')){
          await this.organization.assertPositionAssignable(assignment.position_id,assignment.effective_from);
        }
      }
      await client.query(`UPDATE personnel_change_drafts SET status=$2,decided_at=now(),decided_by=$3,
        rejection_reason=$4,order_number=$5,order_date=$6 WHERE id=$1`,
        [id,decision==='approve'?'approved':'rejected',user.id,decision==='reject'?reason ?? null:null,
          decision==='approve'?orderNumber:null,decision==='approve'?orderDate:null]);
      await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
        VALUES ($1,$2,$3)`,[id,user.id,`${user.role==='platform_admin'?'admin':'director'}_${decision==='approve'?'approved':'rejected'}`]);
      if (decision==='reject' && ['assign_primary','transfer_primary'].includes(draft.rows[0]!.change_type)) {
        await client.query("SELECT set_config('ttl.change_draft_id',$1,true)",[id]);
        await client.query("UPDATE appointments SET status='cancelled' WHERE draft_id=$1 AND status='planned'",[id]);
        await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
          VALUES ($1,$2,'appointment_cancelled')`,[id,user.id]);
      }
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    if (decision==='approve') await this.runDueApplication();
    return this.detail(id,user);
  }

  private async staffingSlot(client:PoolClient,positionId:string,effectiveDate:string,fte:number):Promise<string|null>{
    const allocation=await availableStaffingSlot(client,positionId,effectiveDate,fte);
    // A position with no imported staffing slots remains in legacy mode until the initial schedule is entered.
    if(allocation.managed&&!allocation.slotId)throw new ConflictException('Назначение превышает утверждённое количество ставок по должности');
    return allocation.slotId;
  }

  async applyDue(nowOverride?:string):Promise<void> {
    if (!getConfig().backgroundJobsEnabled) return;
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802614)');
      const clock=nowOverride && /^\d{4}-\d{2}-\d{2}$/.test(nowOverride)
        ? await client.query<{instant:Date;local_date:string}>(
          "SELECT ($1::date::timestamp AT TIME ZONE 'Asia/Dushanbe') AS instant,$1::date::text AS local_date",[nowOverride])
        : nowOverride
          ? await client.query<{instant:Date;local_date:string}>(
            "SELECT $1::timestamptz AS instant,($1::timestamptz AT TIME ZONE 'Asia/Dushanbe')::date::text AS local_date",[nowOverride])
          : await client.query<{instant:Date;local_date:string}>(
            "SELECT now() AS instant,(now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS local_date");
      const {instant,local_date:date}=clock.rows[0]!;
      await reconcileUnassignedAppointments(client,date);
      const drafts=await client.query<{id:string;employee_id:string;status:string;
        change_type:PersonnelDraftSummary['changeType'];
        effective_date:string;target_appointment_id:string|null;decided_by:string;effective_at:Date}>(`SELECT id,employee_id,status,
        type AS change_type,effective_date::text,target_appointment_id,decided_by,effective_at
        FROM personnel_change_drafts WHERE status IN ('approved','applied')
        ORDER BY effective_at,id FOR UPDATE`);
      for (const draft of drafts.rows) {
        await client.query('SELECT pg_advisory_xact_lock(19802617,hashtext($1::text))',[draft.employee_id]);
        await client.query("SELECT set_config('ttl.change_draft_id',$1,true)",[draft.id]);
        if (draft.change_type==='terminate_employee') {
          if (draft.status==='applied' || draft.effective_at>instant) continue;
          const current=await client.query<{id:string;status:string;effective_from:string;effective_to:string|null}>(
            `SELECT a.id,a.status,a.effective_from::text,a.effective_to::text FROM appointments a
             JOIN personnel_change_draft_appointments da ON da.appointment_id=a.id
             WHERE da.draft_id=$1 AND a.employee_id=$2 ORDER BY a.id FOR UPDATE`,[draft.id,draft.employee_id]);
          const active=await client.query<{id:string}>(`SELECT id FROM appointments WHERE employee_id=$1
            AND status IN ('active','planned') ORDER BY id FOR UPDATE`,[draft.employee_id]);
          const captured=new Set(current.rows.map((row)=>row.id));
          if (active.rows.some((row)=>!captured.has(row.id))) {
            throw new ConflictException('Назначения изменились после подготовки увольнения');
          }
          for (const appointment of current.rows) {
            if (appointment.status==='active' ||
              (appointment.status==='planned' && appointment.effective_from<=draft.effective_date)) {
              await client.query(`UPDATE appointments SET status='ended',
                effective_to=CASE WHEN effective_to IS NULL OR effective_to>$2::date
                  THEN $2::date ELSE effective_to END WHERE id=$1`,[appointment.id,draft.effective_date]);
              await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
                VALUES ($1,$2,'appointment_ended')`,[draft.id,draft.decided_by]);
            } else if (appointment.status==='planned') {
              await client.query("UPDATE appointments SET status='cancelled' WHERE id=$1",[appointment.id]);
              await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
                VALUES ($1,$2,'appointment_cancelled')`,[draft.id,draft.decided_by]);
            }
          }
          await client.query("UPDATE employees SET status='terminated' WHERE id=$1",[draft.employee_id]);
          const endedContracts=await client.query(`UPDATE contracts SET status='terminated',
            effective_to=CASE WHEN effective_to IS NULL OR effective_to>$2::date THEN $2::date ELSE effective_to END,
            updated_at=$3 WHERE employee_id=$1 AND status='active' RETURNING source_draft_id`,
          [draft.employee_id,draft.effective_date,instant]);
          for (const contract of endedContracts.rows as Array<{source_draft_id:string}>) await client.query(
            "INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'contract_terminated')",
            [contract.source_draft_id,draft.decided_by]);
          const revokedCards=await client.query<{id:string}>(`UPDATE employee_id_cards SET status='revoked',revoked_at=$2,
            revoke_reason='Трудовые отношения прекращены',updated_at=$2 WHERE employee_id=$1 AND status<>'revoked' RETURNING id`,
          [draft.employee_id,instant]);
          for (const card of revokedCards.rows) await client.query(`INSERT INTO credential_audit_events
            (card_id,actor_user_id,event_type,reason) VALUES ($1,$2,'card_revoked','Трудовые отношения прекращены')`,
          [card.id,draft.decided_by]);
          const cancelledJobs=await client.query<{id:string;card_id:string}>(`UPDATE credential_print_jobs SET status='cancelled',
            updated_at=$2 WHERE employee_id=$1 AND status IN ('queued','claimed','rendering','pdf_ready') RETURNING id,card_id`,[draft.employee_id,instant]);
          for (const job of cancelledJobs.rows) await client.query(`INSERT INTO credential_audit_events
            (card_id,job_id,actor_user_id,event_type,reason) VALUES ($1,$2,$3,'job_cancelled','Трудовые отношения прекращены')`,
          [job.card_id,job.id,draft.decided_by]);
          const disabled=await client.query("UPDATE users SET active=false WHERE employee_id=$1 AND active=true RETURNING id",[draft.employee_id]);
          await client.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE employee_id=$1)',[draft.employee_id]);
          if (disabled.rowCount) await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'employee_access_revoked')`,[draft.id,draft.decided_by]);
          await client.query("UPDATE personnel_change_drafts SET status='applied',applied_at=$2 WHERE id=$1",[draft.id,instant]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'employee_termination_applied')`,[draft.id,draft.decided_by]);
          continue;
        }
        const employee=await client.query<{status:string}>('SELECT status FROM employees WHERE id=$1',[draft.employee_id]);
        if (employee.rows[0]?.status==='terminated') continue;
        if (draft.status==='approved' && draft.effective_at>instant) continue;
        if (draft.change_type==='contract_create') {
          if (draft.status==='applied') continue;
          const snapshot=await client.query<{contract_id:string;number:string;type:string;signed_at:string;
            effective_from:string;effective_to:string|null;probation_until:string|null;basis_document_id:string|null}>(
            `SELECT contract_id,number,type,signed_at::text,effective_from::text,effective_to::text,
             probation_until::text,basis_document_id FROM personnel_change_draft_contracts WHERE draft_id=$1 FOR UPDATE`,[draft.id]);
          const contract=snapshot.rows[0];
          if (!contract) throw new ConflictException('Снимок договора недоступен');
          const active=await client.query("SELECT 1 FROM contracts WHERE employee_id=$1 AND status='active' FOR UPDATE",[draft.employee_id]);
          if (active.rowCount) throw new ConflictException('У сотрудника уже есть действующий договор');
          await client.query(`INSERT INTO contracts (id,employee_id,number,type,signed_at,effective_from,effective_to,
            probation_until,status,basis_document_id,source_draft_id,created_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',$9,$10,$11) ON CONFLICT (source_draft_id) DO NOTHING`,
          [contract.contract_id,draft.employee_id,contract.number,contract.type,contract.signed_at,contract.effective_from,
            contract.effective_to,contract.probation_until,contract.basis_document_id,draft.id,draft.decided_by]);
          await client.query("UPDATE personnel_change_drafts SET status='applied',applied_at=$2 WHERE id=$1",[draft.id,instant]);
          await client.query("INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,'contract_activated')",
            [draft.id,draft.decided_by]);
          continue;
        }
        if (draft.change_type==='transfer_primary') {
          if (draft.status==='applied' || draft.effective_date>date) continue;
          const target=await client.query<{status:string;effective_to:string|null}>(
            `SELECT status,effective_to::text FROM appointments
             WHERE id=$1 AND employee_id=$2 AND kind='primary' FOR UPDATE`,
            [draft.target_appointment_id,draft.employee_id]);
          const proposed=await client.query<{id:string;status:string;effective_from:string;position_id:string;fte:string}>(
            `SELECT id,status,effective_from::text,position_id,fte::text FROM appointments
             WHERE draft_id=$1 AND employee_id=$2 AND kind='primary' FOR UPDATE`,[draft.id,draft.employee_id]);
          const current=target.rows[0];const next=proposed.rows[0];
          if (!current || !next || next.effective_from!==draft.effective_date) {
            throw new ConflictException('Назначения перевода недоступны');
          }
          if (current.status==='ended' && current.effective_to!==draft.effective_date) {
            throw new ConflictException('Основная должность завершена другим кадровым событием');
          }
          if (!['active','ended'].includes(current.status) || !['planned','active'].includes(next.status)) {
            throw new ConflictException('Состояние назначений перевода изменилось');
          }
          if (current.status!=='ended') await client.query(
            "UPDATE appointments SET effective_to=$2,status='ended' WHERE id=$1",
            [draft.target_appointment_id,draft.effective_date]);
          if (next.status!=='active') {
            await this.organization.assertPositionAssignable(next.position_id,draft.effective_date);
            const slotId=await this.staffingSlot(client,next.position_id,draft.effective_date,Number(next.fte));
            await client.query("UPDATE appointments SET status='active',staffing_slot_id=$2 WHERE id=$1",[next.id,slotId]);
          }
          await client.query("UPDATE employees SET status='active' WHERE id=$1",[draft.employee_id]);
          await client.query("UPDATE personnel_change_drafts SET status='applied',applied_at=now() WHERE id=$1",[draft.id]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'primary_transfer_applied')`,[draft.id,draft.decided_by]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'appointment_ended'),($1,$2,'appointment_activated')`,[draft.id,draft.decided_by]);
          continue;
        }
        if (draft.change_type==='end_secondary') {
          if (draft.status==='applied' || draft.effective_date>date) continue;
          const target=await client.query<{kind:string;status:string;effective_to:string|null}>(
            'SELECT kind,status,effective_to::text FROM appointments WHERE id=$1 AND employee_id=$2 FOR UPDATE',
            [draft.target_appointment_id,draft.employee_id]);
          const appointment=target.rows[0];
          if (!appointment || appointment.kind!=='secondary') throw new ConflictException('Целевое совмещение недоступно');
          if (appointment.status==='ended' && appointment.effective_to!==draft.effective_date) {
            throw new ConflictException('Совмещение завершено другим кадровым событием');
          }
          if (appointment.status!=='ended') await client.query(
            "UPDATE appointments SET effective_to=$2,status='ended' WHERE id=$1",
            [draft.target_appointment_id,draft.effective_date]);
          await client.query("UPDATE personnel_change_drafts SET status='applied',applied_at=now() WHERE id=$1",[draft.id]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'secondary_end_applied')`,[draft.id,draft.decided_by]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type)
            VALUES ($1,$2,'appointment_ended')`,[draft.id,draft.decided_by]);
          continue;
        }
        const assignments=await this.assignments(draft.id,client);
        const primary=assignments.find((assignment)=>assignment.kind==='primary');
        if (!primary || primary.effective_from>date) continue;
        if (draft.status==='approved') {
          await client.query("UPDATE personnel_change_drafts SET status='applied',applied_at=now() WHERE id=$1",[draft.id]);
          await client.query(`INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,$3)`,
            [draft.id,draft.decided_by,draft.change_type==='assign_primary'?'primary_assignment_applied':'hire_applied']);
        }
        for (const assignment of assignments) {
          if (assignment.status==='cancelled') continue;
          const next=assignment.effective_from>date?'planned':assignment.effective_to && assignment.effective_to<=date?'ended':'active';
          if(next==='active')await this.organization.assertPositionAssignable(assignment.position_id,assignment.effective_from);
          if (assignment.status===next) continue;
          const slotId=next==='active'
            ?await this.staffingSlot(client,assignment.position_id,assignment.effective_from,Number(assignment.fte)):null;
          await client.query('UPDATE appointments SET status=$2,staffing_slot_id=coalesce($3,staffing_slot_id) WHERE id=$1',
            [assignment.id,next,slotId]);
          if (next!=='planned') {
            await client.query('INSERT INTO personnel_audit_events (draft_id,actor_id,event_type) VALUES ($1,$2,$3)',
              [draft.id,draft.decided_by,next==='active'?'appointment_activated':'appointment_ended']);
          }
        }
        const activePrimary=await client.query(`SELECT 1 FROM appointments
          WHERE employee_id=$1 AND kind='primary' AND effective_from<=$2
            AND (effective_to IS NULL OR effective_to>$2) LIMIT 1`,[draft.employee_id,date]);
        await client.query('UPDATE employees SET status=$2 WHERE id=$1',
          [draft.employee_id,activePrimary.rowCount?'active':'terminated']);
      }
      await client.query(`UPDATE contracts SET status='ended',updated_at=$1
        WHERE status='active' AND effective_to IS NOT NULL AND effective_to<$2::date`,[instant,date]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
