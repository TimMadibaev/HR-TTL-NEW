import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { accessPolicySchema, accessPoliciesSchema, accessUsersSchema, actionPermissionSchema,actionPermissionsSchema,
  managerMappingsSchema,userRoleSchema,type AccessPolicy,type ActionCapability,type ActionPermission,type AuthUser } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';

type Category = 'work' | 'personal' | 'sensitive';
type PolicyRow = { id: string; subject_type: 'role' | 'user'; subject_id: string; category: Category;
  effect: 'allow' | 'deny'; scope: 'company' | 'unit'; unit_id: string };
type ActionPermissionRow={id:string;subject_type:'role'|'user';subject_id:string;capability:ActionCapability;effect:'allow'|'deny'};
export type AccessContext = { user: AuthUser; policies: PolicyRow[]; managerNodes: string[];
  nodeParents: Map<string,string|null> };

function containsPosition(context: AccessContext, rootId: string, positionId: string): boolean {
  if (!context.nodeParents.has(rootId) || !context.nodeParents.has(positionId)) return false;
  const visited = new Set<string>();
  let current: string|null = positionId;
  while (current && !visited.has(current)) {
    if (current === rootId) return true;
    visited.add(current);
    current = context.nodeParents.get(current) ?? null;
  }
  return false;
}

function publicPolicy(row: PolicyRow): AccessPolicy {
  return accessPolicySchema.parse({ id: row.id, subjectType: row.subject_type, subjectId: row.subject_id,
    category: row.category, effect: row.effect, scope: row.scope, unitId: row.unit_id || null });
}

function publicActionPermission(row:ActionPermissionRow):ActionPermission {
  return actionPermissionSchema.parse({id:row.id,subjectType:row.subject_type,subjectId:row.subject_id,
    capability:row.capability,effect:row.effect});
}

const roleActionDefaults:Record<AuthUser['role'],ReadonlySet<ActionCapability>>={
  platform_admin:new Set(['employee_export.create','employee_export.list_own','employee_export.list_all',
    'employee_export.download_own','employee_export.download_all','employee_profile.update','employee_documents.manage']),
  hr_admin:new Set(['employee_export.create','employee_export.list_own','employee_export.download_own',
    'employee_profile.update','employee_documents.manage']),
  hr_specialist:new Set(['employee_export.create','employee_export.list_own','employee_export.download_own',
    'employee_profile.update','employee_documents.manage']),
  general_director:new Set(),department_manager:new Set(),
};

@Injectable()
export class AccessService {
  constructor(private readonly db: DatabaseService) {}

  assertAdmin(user: AuthUser): void {
    if (user.role !== 'platform_admin') throw new ForbiddenException('Настройка доступа доступна администратору');
  }

  async canPerform(user:AuthUser,capability:ActionCapability):Promise<boolean> {
    if(user.role==='platform_admin')return true;
    const result=await this.db.pool.query<{subject_type:'role'|'user';effect:'allow'|'deny'}>(`SELECT subject_type,effect
      FROM action_permissions WHERE capability=$1 AND ((subject_type='user' AND subject_id=$2)
        OR (subject_type='role' AND subject_id=$3))
      ORDER BY CASE subject_type WHEN 'user' THEN 0 ELSE 1 END LIMIT 1`,[capability,user.id,user.role]);
    const override=result.rows[0];if(override)return override.effect==='allow';
    return roleActionDefaults[user.role].has(capability);
  }

  async assertCanPerform(user:AuthUser,capability:ActionCapability,message='Нет прав для выполнения действия'):Promise<void> {
    if(!await this.canPerform(user,capability))throw new ForbiddenException(message);
  }

  async actionPermissions():Promise<{items:ActionPermission[]}> {
    const result=await this.db.pool.query<ActionPermissionRow>(`SELECT id,subject_type,subject_id,capability,effect
      FROM action_permissions ORDER BY subject_type,subject_id,capability`);
    return actionPermissionsSchema.parse({items:result.rows.map(publicActionPermission)});
  }

  async putActionPermission(input:{subjectType:'role'|'user';subjectId:string;capability:ActionCapability;
    effect:'allow'|'deny';reason:string},actorId:string):Promise<ActionPermission> {
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');await this.validateSubject(client,input.subjectType,input.subjectId);
      const result=await client.query<ActionPermissionRow>(`INSERT INTO action_permissions
        (id,subject_type,subject_id,capability,effect) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (subject_type,subject_id,capability) DO UPDATE SET effect=EXCLUDED.effect,updated_at=now()
        RETURNING id,subject_type,subject_id,capability,effect`,
      [randomUUID(),input.subjectType,input.subjectId,input.capability,input.effect]);
      await client.query(`INSERT INTO access_audit_events(actor_id,event_type,subject_id,reason)
        VALUES ($1,'action_permission_set',$2,$3)`,[actorId,`${input.subjectType}:${input.subjectId}:${input.capability}:${input.effect}`,input.reason]);
      await client.query('COMMIT');return publicActionPermission(result.rows[0]!);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async deleteActionPermission(id:string,reason:string,actorId:string):Promise<void> {
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const removed=await client.query<ActionPermissionRow>(
      `DELETE FROM action_permissions WHERE id=$1 RETURNING id,subject_type,subject_id,capability,effect`,[id]);
      if(!removed.rowCount)throw new NotFoundException('Правило действия не найдено');const permission=removed.rows[0]!;
      await client.query(`INSERT INTO access_audit_events(actor_id,event_type,subject_id,reason)
        VALUES ($1,'action_permission_deleted',$2,$3)`,[actorId,
        `${permission.subject_type}:${permission.subject_id}:${permission.capability}:${permission.effect}`,reason]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async context(user: AuthUser): Promise<AccessContext> {
    if (user.role === 'platform_admin') return { user, policies: [], managerNodes: [], nodeParents: new Map() };
    const [policies, managers, nodes] = await Promise.all([
      this.db.pool.query<PolicyRow>(
        `SELECT id,subject_type,subject_id,category,effect,scope,unit_id FROM access_policies
         WHERE (subject_type='role' AND subject_id=$1) OR (subject_type='user' AND subject_id=$2)`,
        [user.role,user.id],
      ),
      this.db.pool.query<{node_id:string}>(`SELECT DISTINCT s.position_id node_id
        FROM users u JOIN appointments a ON a.employee_id=u.employee_id AND a.status='active'
        JOIN staffing_slots s ON s.id=a.staffing_slot_id AND s.is_head=true AND s.status='active'
        WHERE u.id=$1 AND u.active=true AND a.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (a.effective_to IS NULL OR a.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
          AND s.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (s.effective_to IS NULL OR s.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)`,[user.id]),
      this.db.pool.query<{id:string;parent_id:string|null}>('SELECT id,parent_id FROM organization_nodes'),
    ]);
    return { user, policies: policies.rows, managerNodes: managers.rows.map((row) => row.node_id),
      nodeParents: new Map(nodes.rows.map((row)=>[row.id,row.parent_id])) };
  }

  canView(context: AccessContext, category: Category, positionIds: string[], delegatedDraftReview = false,
    managerAssignmentScope = true): boolean {
    const { user } = context;
    if (user.role === 'platform_admin') return true;
    const relevant = context.policies.filter((policy) => policy.category === category &&
      (policy.scope === 'company' || positionIds.some((positionId) => containsPosition(context,policy.unit_id,positionId))));
    if (relevant.some((policy) => policy.effect === 'deny')) return false;
    if (relevant.some((policy) => policy.effect === 'allow')) return true;
    if (delegatedDraftReview && category === 'work' && user.role === 'department_manager') return true;
    if (user.role === 'hr_specialist' || user.role === 'hr_admin') return true;
    if (user.role === 'general_director') return category === 'work';
    if (managerAssignmentScope && user.role === 'department_manager' && category === 'work') {
      return context.managerNodes.some((nodeId) => positionIds.some((positionId) => containsPosition(context,nodeId,positionId)));
    }
    return false;
  }

  async assertCanCreateDraft(user: AuthUser, positionIds: string[],allowPlatformAdmin=false): Promise<void> {
    if (user.role==='platform_admin'&&allowPlatformAdmin)return;
    if (user.role !== 'hr_specialist' && user.role !== 'hr_admin') throw new ForbiddenException('Создание проекта доступно кадровику');
    if (!this.canView(await this.context(user), 'work', positionIds)) throw new ForbiddenException('Нет доступа к выбранной области');
  }

  async auditSensitiveView(actorId: string, employeeId: string): Promise<void> {
    await this.db.pool.query(`INSERT INTO access_audit_events (actor_id,event_type,employee_id)
      VALUES ($1,'sensitive_viewed',$2)`,[actorId,employeeId]);
  }

  async users(): Promise<{ items: Array<{ id: string; email: string; displayName: string; role: AuthUser['role'] }> }> {
    const result = await this.db.pool.query<{ id:string; email:string; display_name:string; role:AuthUser['role'] }>(
      'SELECT id,email,display_name,role FROM users WHERE active=true ORDER BY display_name,email',
    );
    return accessUsersSchema.parse({ items: result.rows.map((row) => ({ id:row.id,email:row.email,displayName:row.display_name,role:row.role })) });
  }

  async policies(): Promise<{ items: AccessPolicy[] }> {
    const result = await this.db.pool.query<PolicyRow>(
      'SELECT id,subject_type,subject_id,category,effect,scope,unit_id FROM access_policies ORDER BY subject_type,subject_id,category,scope,unit_id',
    );
    return accessPoliciesSchema.parse({ items: result.rows.map(publicPolicy) });
  }

  private async validateSubject(client: PoolClient, type: 'role' | 'user', id: string): Promise<void> {
    if (type === 'role') {
      if (!userRoleSchema.safeParse(id).success) throw new BadRequestException('Неизвестная роль');
      if (id === 'platform_admin') throw new ForbiddenException('Полный просмотр администратора нельзя изменить');
      return;
    }
    const user = await client.query<{role:string}>('SELECT role FROM users WHERE id=$1 AND active=true', [id]);
    if (!user.rowCount) throw new NotFoundException('Пользователь не найден');
    if (user.rows[0]!.role === 'platform_admin') throw new ForbiddenException('Полный просмотр администратора нельзя изменить');
  }

  async putPolicy(input: {subjectType:'role'|'user';subjectId:string;category:Category;effect:'allow'|'deny';
    scope:'company'|'unit';unitId?:string;reason:string}, actorId: string): Promise<AccessPolicy> {
    const unitId = input.scope === 'unit' ? input.unitId ?? '' : '';
    if (input.scope === 'unit') {
      const node=await this.db.pool.query('SELECT 1 FROM organization_nodes WHERE id=$1',[unitId]);
      if (!node.rowCount) throw new BadRequestException('Выберите ветку из утверждённой структуры');
    }
    if (input.scope === 'company' && input.unitId) throw new BadRequestException('Для всей компании подразделение не указывается');
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await this.validateSubject(client,input.subjectType,input.subjectId);
      const result = await client.query<PolicyRow>(`INSERT INTO access_policies
        (id,subject_type,subject_id,category,effect,scope,unit_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (subject_type,subject_id,category,scope,unit_id)
        DO UPDATE SET effect=EXCLUDED.effect,updated_at=now()
        RETURNING id,subject_type,subject_id,category,effect,scope,unit_id`,
      [randomUUID(),input.subjectType,input.subjectId,input.category,input.effect,input.scope,unitId]);
      await client.query(`INSERT INTO access_audit_events (actor_id,event_type,subject_id,reason)
        VALUES ($1,'policy_set',$2,$3)`, [actorId,`${input.subjectType}:${input.subjectId}:${input.category}:${input.scope}:${unitId}:${input.effect}`,input.reason]);
      await client.query('COMMIT');
      return publicPolicy(result.rows[0]!);
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async deletePolicy(id: string, reason: string, actorId: string): Promise<void> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const removed = await client.query<PolicyRow>(
        'DELETE FROM access_policies WHERE id=$1 RETURNING id,subject_type,subject_id,category,effect,scope,unit_id',[id]);
      if (!removed.rowCount) throw new NotFoundException('Правило не найдено');
      const policy = removed.rows[0]!;
      await client.query(`INSERT INTO access_audit_events (actor_id,event_type,subject_id,reason)
        VALUES ($1,'policy_deleted',$2,$3)`,[actorId,`${policy.subject_type}:${policy.subject_id}:${policy.category}:${policy.scope}:${policy.unit_id}`,reason]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async managers(): Promise<{items:Array<{nodeId:string;userId:string;displayName:string}>}> {
    const result = await this.db.pool.query<{node_id:string;user_id:string;display_name:string}>(
      `SELECT s.position_id node_id,u.id user_id,u.display_name
       FROM staffing_slots s JOIN appointments a ON a.staffing_slot_id=s.id AND a.status='active'
       JOIN users u ON u.employee_id=a.employee_id AND u.active=true
       WHERE s.is_head=true AND s.status='active'
         AND a.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
         AND (a.effective_to IS NULL OR a.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
         AND s.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
         AND (s.effective_to IS NULL OR s.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
       ORDER BY s.position_id,u.display_name`);
    return managerMappingsSchema.parse({items:result.rows.map((row)=>({nodeId:row.node_id,userId:row.user_id,displayName:row.display_name}))});
  }

  async effective(userId:string, employeeId:string):Promise<{work:boolean;personal:boolean;sensitive:boolean}> {
    const [user, positions] = await Promise.all([
      this.db.pool.query<{id:string;email:string;display_name:string;role:AuthUser['role']}>(
        'SELECT id,email,display_name,role FROM users WHERE id=$1 AND active=true',[userId]),
      this.db.pool.query<{position_id:string;employee_status:string}>(`SELECT a.position_id,e.status AS employee_status
        FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
        LEFT JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE e.id=$1
          AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
            OR (e.status='terminated' AND a.status='ended'))`,[employeeId]),
    ]);
    if (!user.rowCount) throw new NotFoundException('Пользователь не найден');
    const employee = await this.db.pool.query('SELECT 1 FROM employees WHERE id=$1',[employeeId]);
    if (!employee.rowCount) throw new NotFoundException('Карточка не найдена');
    const row=user.rows[0]!;
    const context=await this.context({id:row.id,email:row.email,displayName:row.display_name,role:row.role});
    const terminated=positions.rows[0]?.employee_status==='terminated';
    const ids=positions.rows.map((position)=>position.position_id).filter(Boolean);
    const managerScope=!(terminated && row.role==='department_manager');
    return {work:this.canView(context,'work',ids,false,managerScope),
      personal:this.canView(context,'personal',ids,false,managerScope),
      sensitive:this.canView(context,'sensitive',ids,false,managerScope)};
  }
}
