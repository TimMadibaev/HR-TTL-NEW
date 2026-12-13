import { Injectable } from '@nestjs/common';
import type { AuthUser, DashboardActionItem, DashboardSummary, PersonnelDraftSummary } from '@ttl-hr/contracts';
import { AccessService } from '../access/access.service';
import { ApprovalService } from '../approvals/approval.service';
import { DatabaseService } from '../database.service';
import { StaffingService } from '../staffing/staffing.service';

type EmployeeRow={id:string;status:string;total_fte:string;secondary_count:string;position_ids:string[]};
type DueRow={id:string;employee_id:string;employee_name:string;due_on:string;days:number};
type ContractDueRow={id:string;employee_id:string;employee_name:string;effective_to:string|null;
  probation_until:string|null;contract_days:number|null;probation_days:number|null};

const changeLabels:Record<PersonnelDraftSummary['changeType'],string>={
  hire:'Приём сотрудника',assign_primary:'Назначение должности',end_secondary:'Завершение совмещения',transfer_primary:'Перевод сотрудника',
  terminate_employee:'Увольнение сотрудника',contract_create:'Трудовой договор',
};

function urgency(days:number|null):DashboardActionItem['urgency'] {
  if(days===null)return 'normal';
  if(days<=7)return 'critical';
  if(days<=30)return 'attention';
  return 'normal';
}

@Injectable()
export class DashboardService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService,
    private readonly approvals:ApprovalService,private readonly staffing:StaffingService) {}

  async summary(user:AuthUser):Promise<DashboardSummary> {
    const context=await this.access.context(user);
    const employees=await this.db.pool.query<EmployeeRow>(`SELECT e.id,e.status,
      coalesce(sum(a.fte) FILTER (WHERE a.status='active'),0)::text total_fte,
      count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='active')::text secondary_count,
      coalesce(array_agg(DISTINCT a.position_id) FILTER (WHERE a.position_id IS NOT NULL
        AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
          OR (e.status='terminated' AND a.status='ended'))),'{}') position_ids
      FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
      LEFT JOIN personnel_change_drafts d ON d.id=a.draft_id
      GROUP BY e.id ORDER BY e.id`);
    const visible=employees.rows.filter((row)=>this.access.canView(context,'work',row.position_ids,false,
      !(user.role==='department_manager'&&row.status==='terminated')));
    const visibleIds=visible.map((row)=>row.id);
    const positions=new Map(visible.map((row)=>[row.id,row.position_ids]));
    const employed=visible.filter((row)=>['active','on_leave','suspended'].includes(row.status));

    const documents=visibleIds.length ? await this.db.pool.query<DueRow>(`SELECT d.id,d.employee_id,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) employee_name,d.expires_on::text due_on,
      (d.expires_on-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int days
      FROM employee_documents d JOIN employees e ON e.id=d.employee_id
      WHERE d.employee_id=ANY($1::uuid[]) AND d.status='clean' AND d.expires_on BETWEEN
        (now() AT TIME ZONE 'Asia/Dushanbe')::date AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+90
      ORDER BY d.expires_on,d.id`,[visibleIds]) : {rows:[] as DueRow[]};
    const visibleDocuments=documents.rows.filter((row)=>this.access.canView(context,'sensitive',positions.get(row.employee_id)??[]));

    const contracts=visibleIds.length ? await this.db.pool.query<ContractDueRow>(`SELECT c.id,c.employee_id,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) employee_name,c.effective_to::text,c.probation_until::text,
      CASE WHEN c.effective_to IS NULL THEN NULL ELSE
        (c.effective_to-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int END contract_days,
      CASE WHEN c.probation_until IS NULL THEN NULL ELSE
        (c.probation_until-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int END probation_days
      FROM contracts c JOIN employees e ON e.id=c.employee_id
      WHERE c.employee_id=ANY($1::uuid[]) AND c.status='active' AND (
        (c.type='fixed_term' AND c.effective_to BETWEEN (now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+30)
        OR c.probation_until BETWEEN (now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+14)
      ORDER BY least(coalesce(c.effective_to,'infinity'::date),coalesce(c.probation_until,'infinity'::date)),c.id`,[visibleIds])
      : {rows:[] as ContractDueRow[]};
    const contractDue=contracts.rows.filter((row)=>row.effective_to&&row.contract_days!==null);
    const probationDue=contracts.rows.filter((row)=>row.probation_until&&row.probation_days!==null);
    const [draftResult,staffing]=await Promise.all([this.approvals.list(user),this.staffing.summary(user)]);
    const drafts=draftResult.items;
    const pending=drafts.filter((draft)=>draft.status==='pending_approval');
    const open=drafts.filter((draft)=>['draft','pending_approval','approved'].includes(draft.status));

    const actionItems:DashboardActionItem[]=[
      ...pending.map((draft)=>({id:`approval:${draft.id}`,kind:'approval' as const,
        title:changeLabels[draft.changeType],detail:draft.employeeFullName,href:`/approvals/${draft.id}` as const,
        dueOn:draft.effectiveDate,urgency:urgency(0)})),
      ...visibleDocuments.map((row)=>({id:`document:${row.id}`,kind:'document_expiring' as const,
        title:'Истекает документ',detail:row.employee_name,href:`/employees/${row.employee_id}` as const,
        dueOn:row.due_on,urgency:urgency(row.days)})),
      ...contractDue.map((row)=>({id:`contract:${row.id}`,kind:'contract_expiring' as const,
        title:'Заканчивается договор',detail:row.employee_name,href:`/employees/${row.employee_id}` as const,
        dueOn:row.effective_to!,urgency:urgency(row.contract_days)})),
      ...probationDue.map((row)=>({id:`probation:${row.id}`,kind:'probation_expiring' as const,
        title:'Завершается испытательный срок',detail:row.employee_name,href:`/employees/${row.employee_id}` as const,
        dueOn:row.probation_until!,urgency:urgency(row.probation_days)})),
    ].sort((left,right)=>(left.dueOn??'9999-12-31').localeCompare(right.dueOn??'9999-12-31')).slice(0,12);

    return {
      generatedAt:new Date().toISOString(),scope:user.role==='department_manager'?'managed_branch':'company',
      metrics:{headcount:employed.length,totalFte:employed.reduce((sum,row)=>sum+Number(row.total_fte),0),
        activeSecondaryAppointments:employed.reduce((sum,row)=>sum+Number(row.secondary_count),0),
        pendingApprovals:pending.length,expiringDocuments:visibleDocuments.length,expiringContracts:contractDue.length,
        probationEnding:probationDue.length,vacantFte:staffing.totals.vacantFte,
        openTasks:open.length+visibleDocuments.length+contractDue.length+probationDue.length},
      actionItems,
    };
  }
}
