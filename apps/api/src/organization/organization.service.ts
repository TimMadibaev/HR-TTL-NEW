import { createHash,randomUUID } from 'node:crypto';
import { BadRequestException,ConflictException,ForbiddenException,Injectable,OnModuleInit } from '@nestjs/common';
import { organizationChangeRequestSchema,organizationTreeSchema,type AuthUser,
  type CreateOrganizationChangeRequest,type OrganizationChangeRequest,type OrganizationNode,type OrganizationTree,
  type StaffingChangeDecision } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { AdminApprovalPolicyService } from '../admin-approval-policy/admin-approval-policy.service';
import { approvedStructure } from './approved-structure';

type FlatNode={id:string;name:string;kind:'unit'|'position';parentId:string|null};
type VersionRow={id:string;node_id:string;parent_id:string|null;status:'active'|'reorganized'|'archived';
  effective_from:string;effective_to:string|null;version:number};
type RequestRow={id:string;node_id:string;node_name:string;action:'create'|'archive'|'restore'|'rename'|'move';new_name:string|null;new_name_tg:string|null;new_parent_id:string|null;new_kind:'unit'|'position'|null;
  status:'pending_approval'|'approved'|'applied'|'rejected'|'conflicted';effective_date:string;basis:string;
  created_by_name:string;created_at:Date;decided_by_name:string|null;decided_at:Date|null;
  rejection_reason:string|null;conflict_reason:string|null;order_number:string|null;order_date:string|null};

function flatten(nodes:OrganizationNode[],parentId:string|null=null):FlatNode[]{
  const result:FlatNode[]=[];
  for(const node of nodes){
    result.push({id:node.id,name:node.name,kind:node.kind,parentId});
    result.push(...flatten(node.children,node.id));
  }
  return result;
}

function pathTo(id:string,nodes:OrganizationNode[]=approvedStructure.roots,path:OrganizationNode[]=[]):OrganizationNode[]|null{
  for(const node of nodes){
    const next=[...path,node];if(node.id===id)return next;
    const nested=pathTo(id,node.children,next);if(nested)return nested;
  }
  return null;
}

const normalizedUnitName=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
function hasSiblingUnit(roots:OrganizationNode[],parentId:string,name:string,exceptId?:string):boolean{
  const parent=pathTo(parentId,roots)?.at(-1);
  return Boolean(parent?.children.some((child)=>child.kind==='unit'&&child.id!==exceptId&&child.effectiveStatus==='active'&&normalizedUnitName(child.name)===normalizedUnitName(name)));
}

function publicRequest(row:RequestRow):OrganizationChangeRequest{
  return organizationChangeRequestSchema.parse({id:row.id,nodeId:row.node_id,nodeName:row.node_name,action:row.action,
  newName:row.new_name,newNameTg:row.new_name_tg??null,newParentId:row.new_parent_id,newKind:row.new_kind,
    status:row.status,effectiveDate:row.effective_date,basis:row.basis,createdByName:row.created_by_name,
    createdAt:row.created_at.toISOString(),decidedByName:row.decided_by_name,
    decidedAt:row.decided_at?.toISOString()??null,rejectionReason:row.rejection_reason,
    conflictReason:row.conflict_reason,orderNumber:row.order_number,orderDate:row.order_date});
}

const requestSelect=`SELECT r.id,r.node_id,CASE WHEN r.action='move' THEN n.name ELSE COALESCE(r.new_name,n.name) END node_name,r.action,r.new_name,r.new_name_tg,r.new_parent_id,r.new_kind,r.status,r.effective_date::text,r.basis,
  creator.display_name created_by_name,r.created_at,decider.display_name decided_by_name,r.decided_at,
  r.rejection_reason,r.conflict_reason,r.order_number,r.order_date::text
  FROM organization_change_requests r JOIN organization_nodes n ON n.id=r.node_id
  JOIN users creator ON creator.id=r.created_by LEFT JOIN users decider ON decider.id=r.decided_by`;

@Injectable()
export class OrganizationService implements OnModuleInit{
  constructor(private readonly db:DatabaseService,private readonly policy?:AdminApprovalPolicyService){}

  async onModuleInit():Promise<void>{await this.ensureSnapshot();}

  private async ensureSnapshot():Promise<void>{
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      for(const node of flatten(approvedStructure.roots)){
        await client.query(`INSERT INTO organization_nodes(id,name,kind,parent_id,snapshot_version)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING`,
        [node.id,node.name,node.kind,node.parentId,approvedStructure.snapshotVersion]);
        await client.query(`INSERT INTO organization_node_versions
          (id,node_id,parent_id,status,effective_from,version)
          SELECT $1,$2,$3,'active',$4,1 WHERE NOT EXISTS
            (SELECT 1 FROM organization_node_versions WHERE node_id=$2)`,
        [randomUUID(),node.id,node.parentId,approvedStructure.snapshotVersion]);
      }
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  private async today(client:PoolClient|DatabaseService['pool']=this.db.pool):Promise<string>{
    const result=await client.query<{today:string}>("SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text today");
    return result.rows[0]!.today;
  }

  private async refreshDue():Promise<void>{
    const due=await this.db.pool.query<{id:string;node_id:string;decided_by:string|null}>(`UPDATE organization_change_requests
      SET status='applied' WHERE status='approved' AND effective_date<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
      RETURNING id,node_id,decided_by`);
    for(const item of due.rows)await this.db.pool.query(`INSERT INTO organization_audit_events
      (request_id,node_id,actor_id,event_type) VALUES ($1,$2,$3,'applied')`,[item.id,item.node_id,item.decided_by]);
  }

  async tree():Promise<OrganizationTree>{
    await this.refreshDue();
    const nodeRows=await this.db.pool.query<{id:string;name:string;kind:'unit'|'position';parent_id:string|null}>(
      'SELECT id,name,kind,parent_id FROM organization_nodes ORDER BY id');
    const states=await this.db.pool.query<{node_id:string;status:OrganizationNode['status'];parent_id:string|null}>(`SELECT DISTINCT ON(node_id)
      node_id,status,parent_id FROM organization_node_versions WHERE effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
      AND (effective_to IS NULL OR effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)
      ORDER BY node_id,effective_from DESC,version DESC`);
    const status=new Map(states.rows.map((row)=>[row.node_id,row.status]));
    const currentParent=new Map(states.rows.map((row)=>[row.node_id,row.parent_id]));
    const effectiveRows=nodeRows.rows.filter((row)=>status.has(row.id));
    const nodeMap=new Map(effectiveRows.map((row)=>[row.id,{id:row.id,name:row.name,kind:row.kind,status:'active' as const,effectiveStatus:'active' as const,children:[] as OrganizationNode[]} ]));
    const roots:OrganizationNode[]=[];
    for(const row of effectiveRows){const current=nodeMap.get(row.id)!;const parentId=currentParent.get(row.id);
      if(parentId&&nodeMap.has(parentId))nodeMap.get(parentId)!.children.push(current);else roots.push(current);}
    const decorate=(nodes:OrganizationNode[],inherited:OrganizationNode['status']='active'):OrganizationNode[]=>nodes.map((node)=>{
      const own=status.get(node.id)??'active';const effective=inherited==='active'?own:inherited;
      return {...node,status:own,effectiveStatus:effective,children:decorate(node.children,effective)};
    });
    return organizationTreeSchema.parse({...approvedStructure,roots:decorate(roots)});
  }

  /** Resolve the current approved graph, including structure changes applied from the UI. */
  async pathToNode(id:string):Promise<OrganizationNode[]|null>{
    const structure=await this.tree();
    return pathTo(id,structure.roots,[]);
  }

  async findPosition(id:string):Promise<OrganizationNode|null>{
    const path=await this.pathToNode(id);
    const node=path?.at(-1);
    return node?.kind==='position' ? node : null;
  }

  async assertPositionAssignable(positionId:string,effectiveDate:string):Promise<void>{
    const path=await this.pathToNode(positionId);
    if(!path||path.at(-1)?.kind!=='position')throw new BadRequestException('Должность отсутствует в утверждённой схеме');
    const states=await this.db.pool.query<{node_id:string;name:string;status:OrganizationNode['status']}>(`SELECT n.id node_id,n.name,v.status
      FROM organization_nodes n JOIN LATERAL (SELECT status FROM organization_node_versions
        WHERE node_id=n.id AND effective_from<=$2::date AND (effective_to IS NULL OR effective_to>=$2::date)
        ORDER BY effective_from DESC,version DESC LIMIT 1) v ON true
      WHERE n.id=ANY($1::text[])`,[path.map((node)=>node.id),effectiveDate]);
    const unavailable=states.rows.find((row)=>row.status!=='active');
    if(unavailable)throw new ConflictException({code:'ORGANIZATION_BRANCH_UNAVAILABLE',
      message:`Нельзя назначить сотрудника: ветка «${unavailable.name}» имеет статус «${unavailable.status}»`,
      nodeId:unavailable.node_id,status:unavailable.status,effectiveDate});
  }

  async requests(user:AuthUser):Promise<{items:OrganizationChangeRequest[]}>{
    if(!['platform_admin','hr_admin','hr_specialist','general_director'].includes(user.role))
      throw new ForbiddenException('Нет доступа к изменениям структуры');
    await this.refreshDue();
    const result=await this.db.pool.query<RequestRow>(`${requestSelect} ORDER BY r.created_at DESC,r.id DESC`);
    return {items:result.rows.map(publicRequest)};
  }

  async createRequest(input:CreateOrganizationChangeRequest,actor:AuthUser):Promise<OrganizationChangeRequest>{
    if(!['platform_admin','hr_admin','hr_specialist'].includes(actor.role))throw new ForbiddenException('Проект изменения структуры создаёт кадровик или администратор');
    const structure=await this.tree();
    const path=pathTo(input.nodeId,structure.roots);const node=path?.at(-1);
    if(!node)throw new BadRequestException('Ветка отсутствует в утверждённой структуре');
    if(input.action==='create'){
      if(node.effectiveStatus!=='active')throw new BadRequestException('Выберите действующую ветку структуры');
      if(!input.newName||!input.newKind)throw new BadRequestException('Укажите название и тип нового элемента');
    }
    if(node.id==='ceo'&&['move','archive','restore'].includes(input.action))
      throw new BadRequestException('Корневую ветку компании нельзя перемещать или архивировать');
    if((input.action==='rename')&&!input.newName)throw new BadRequestException('Укажите новое название');
    if(input.action==='move'){
      if(!input.newParentId)throw new BadRequestException('Выберите новое родительское подразделение');
      const parent=pathTo(input.newParentId,structure.roots)?.at(-1);
      if(!parent||parent.effectiveStatus!=='active')
        throw new BadRequestException('Выберите действующее подразделение или руководящую должность');
      if(input.newParentId===node.id||pathTo(input.newParentId,structure.roots)?.some((item)=>item.id===node.id))throw new BadRequestException('Нельзя переместить ветку внутрь самой себя');
    }
    const siblingParentId=input.action==='create'?node.id:input.action==='move'?input.newParentId:path?.at(-2)?.id;
    const siblingName=input.action==='create'||input.action==='rename'?input.newName:node.name;
    if((input.action==='create'&&input.newKind==='unit'||node.kind==='unit'&&['rename','move','restore'].includes(input.action))&&
      siblingParentId&&siblingName&&hasSiblingUnit(structure.roots,siblingParentId,siblingName,node.id))
      throw new ConflictException('В этой ветке уже есть действующее подразделение с таким названием');
    const today=await this.today();if(input.effectiveDate<today)throw new BadRequestException('Дата изменения не может быть прошедшей');
    const current=await this.db.pool.query<VersionRow>(`SELECT id,node_id,parent_id,status,effective_from::text,effective_to::text,version
      FROM organization_node_versions WHERE node_id=$1 AND effective_from<=$2::date
        AND (effective_to IS NULL OR effective_to>=$2::date) ORDER BY effective_from DESC,version DESC LIMIT 1`,
    [node.id,input.effectiveDate]);
    if(!current.rowCount)throw new ConflictException('На выбранную дату версия ветки не определена');
    const required=input.action==='archive'?'active':input.action==='restore'?'archived':'active';
    if(current.rows[0]!.status!==required)throw new ConflictException(input.action==='archive'
      ?'Архивировать можно только действующую ветку':'Восстановить можно только архивную ветку');
    const normalized={nodeId:node.id,action:input.action,effectiveDate:input.effectiveDate,basis:input.basis.trim(),newName:input.newName?.trim()??null,
      newNameTg:input.action==='create'?input.newNameTg?.trim()||null:null,newParentId:input.action==='create'?node.id:(input.newParentId??null),newKind:input.newKind??null};
    const fingerprint=createHash('sha256').update(JSON.stringify(normalized)).digest('hex');const id=randomUUID();
    try{
      await this.db.pool.query(`INSERT INTO organization_change_requests
        (id,node_id,action,expected_version,effective_date,basis,idempotency_key,request_fingerprint,created_by,new_name,new_name_tg,new_parent_id,new_kind)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id,node.id,input.action,current.rows[0]!.version,input.effectiveDate,normalized.basis,input.idempotencyKey,fingerprint,actor.id,normalized.newName,normalized.newNameTg,normalized.newParentId,normalized.newKind]);
      await this.db.pool.query(`INSERT INTO organization_audit_events(request_id,node_id,actor_id,event_type,reason)
        VALUES ($1,$2,$3,'request_created',$4)`,[id,node.id,actor.id,normalized.basis]);
    }catch(error){
      if((error as {code?:string}).code==='23505'){
        const existing=await this.db.pool.query<RequestRow>(`${requestSelect}
          WHERE r.created_by=$1 AND r.idempotency_key=$2`,[actor.id,input.idempotencyKey]);
        if(existing.rowCount){
          const raw=await this.db.pool.query<{request_fingerprint:string}>(
            'SELECT request_fingerprint FROM organization_change_requests WHERE id=$1',[existing.rows[0]!.id]);
          if(raw.rows[0]!.request_fingerprint!==fingerprint)throw new ConflictException('Ключ запроса уже использован с другими данными');
          return publicRequest(existing.rows[0]!);
        }
        // A previous automatic approval may have failed after the request was
        // created. Let an identical retry resume that pending request.
        if(input.action!=='create'){
          const pending=await this.db.pool.query<{id:string;request_fingerprint:string}>(
            `SELECT id,request_fingerprint FROM organization_change_requests
              WHERE node_id=$1 AND created_by=$2 AND status='pending_approval' AND action<>'create'`,
            [node.id,actor.id]);
          if(pending.rows[0]?.request_fingerprint===fingerprint){
            const retry=await this.db.pool.query<RequestRow>(`${requestSelect} WHERE r.id=$1`,[pending.rows[0].id]);
            return publicRequest(retry.rows[0]!);
          }
        }
        throw new ConflictException('Для этой ветки уже подготовлен проект изменения');
      }
      throw error;
    }
    const created=await this.db.pool.query<RequestRow>(`${requestSelect} WHERE r.id=$1`,[id]);return publicRequest(created.rows[0]!);
  }

  private async assertBranchEmpty(client:PoolClient,nodeId:string,effectiveDate:string):Promise<void>{
    const branch=await client.query<{id:string;kind:'unit'|'position'}>(`WITH RECURSIVE branch AS (
      SELECT id,kind FROM organization_nodes WHERE id=$1
      UNION ALL SELECT child.id,child.kind FROM organization_nodes child JOIN branch parent ON child.parent_id=parent.id
    ) SELECT id,kind FROM branch`,[nodeId]);
    if(!branch.rowCount)throw new ConflictException('Ветка структуры больше не существует');
    const positions=branch.rows.filter((item)=>item.kind==='position').map((item)=>item.id);if(!positions.length)return;
    const occupied=await client.query<{count:string}>(`SELECT count(*)::text count FROM appointments
      WHERE position_id=ANY($1::text[]) AND status IN ('active','planned')
        AND (effective_to IS NULL OR effective_to>=$2::date)`,[positions,effectiveDate]);
    if(Number(occupied.rows[0]!.count)>0)throw new ConflictException(
      'Сначала завершите или перенесите действующие и запланированные назначения архивируемой ветки');
    const staffing=await client.query<{count:string}>(`SELECT count(*)::text count FROM staffing_slots
      WHERE position_id=ANY($1::text[]) AND status='active'
        AND (effective_to IS NULL OR effective_to>=$2::date)`,[positions,effectiveDate]);
    if(Number(staffing.rows[0]!.count)>0)throw new ConflictException(
      'Сначала закройте штатные единицы архивируемой ветки');
  }

  async decide(id:string,input:StaffingChangeDecision,actor:AuthUser):Promise<OrganizationChangeRequest>{
    if(actor.role!=='general_director' && !(this.policy && await this.policy.canDecide(actor)))
      throw new ForbiddenException('Решение принимает генеральный директор или администратор при включённой настройке');
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      const request=await client.query<{node_id:string;action:'create'|'archive'|'restore'|'rename'|'move';expected_version:number;
        status:string;effective_date:string;new_name:string|null;new_name_tg:string|null;new_parent_id:string|null;new_kind:'unit'|'position'|null}>(`SELECT node_id,action,expected_version,status,effective_date::text,new_name,new_name_tg,new_parent_id,new_kind
        FROM organization_change_requests WHERE id=$1 FOR UPDATE`,[id]);
      if(!request.rowCount)throw new BadRequestException('Проект изменения структуры не найден');
      const row=request.rows[0]!;if(row.status!=='pending_approval')throw new ConflictException('Решение по проекту уже принято');
      if(input.decision==='reject'){
        await client.query(`UPDATE organization_change_requests SET status='rejected',decided_by=$2,decided_at=now(),
          rejection_reason=$3 WHERE id=$1`,[id,actor.id,input.reason]);
        await client.query(`INSERT INTO organization_audit_events(request_id,node_id,actor_id,event_type,reason)
          VALUES ($1,$2,$3,'rejected',$4)`,[id,row.node_id,actor.id,input.reason]);
      }else{
        const current=await client.query<VersionRow>(`SELECT id,node_id,parent_id,status,effective_from::text,effective_to::text,version
          FROM organization_node_versions WHERE node_id=$1 AND effective_from<=$2::date
            AND (effective_to IS NULL OR effective_to>=$2::date)
          ORDER BY effective_from DESC,version DESC LIMIT 1 FOR UPDATE`,[row.node_id,row.effective_date]);
        const version=current.rows[0];const expectedStatus=row.action==='restore'?'archived':'active';
        const versionConflict=!version||version.version!==row.expected_version||version.status!==expectedStatus||(row.action!=='create'&&row.effective_date<=version.effective_from);
        let moveConflict=false;
        if(row.action==='move'&&!versionConflict){
          // Serialize approvals and check the latest approved parent chain before changing it.
          await client.query('LOCK TABLE organization_nodes IN SHARE ROW EXCLUSIVE MODE');
          const target=await client.query<{cycle:boolean;target_kind:'unit'|'position'|null;source_kind:'unit'|'position'|null}>(`WITH RECURSIVE parents(id,parent_id) AS (
            SELECT id,parent_id FROM organization_nodes WHERE id=$1
            UNION SELECT ancestor.id,ancestor.parent_id FROM organization_nodes ancestor JOIN parents child ON ancestor.id=child.parent_id
          ) SELECT EXISTS(SELECT 1 FROM parents WHERE id=$2) cycle,
            (SELECT kind FROM organization_nodes WHERE id=$1) target_kind,
            (SELECT kind FROM organization_nodes WHERE id=$2) source_kind`,[row.new_parent_id,row.node_id]);
          const state=target.rows[0]!;
          moveConflict=state.cycle||!state.target_kind;
        }
        let nameConflict=false;
        if(!versionConflict&&!moveConflict&&['create','rename','move','restore'].includes(row.action)){
          const source=await client.query<{name:string;kind:'unit'|'position'}>('SELECT name,kind FROM organization_nodes WHERE id=$1',[row.node_id]);
          if(row.action==='create'?row.new_kind==='unit':source.rows[0]?.kind==='unit'){
            await client.query('LOCK TABLE organization_nodes IN SHARE ROW EXCLUSIVE MODE');
            const parentId=row.action==='create'?row.node_id:row.action==='move'?row.new_parent_id:version!.parent_id;
            const name=row.new_name||source.rows[0]!.name;
            const duplicate=await client.query<{duplicate:boolean}>(`SELECT EXISTS (
              SELECT 1 FROM organization_nodes sibling JOIN LATERAL (
                SELECT status,parent_id FROM organization_node_versions v
                WHERE v.node_id=sibling.id AND v.effective_from<=$4::date
                  AND (v.effective_to IS NULL OR v.effective_to>=$4::date)
                ORDER BY v.effective_from DESC,v.version DESC LIMIT 1
              ) state ON true
              WHERE sibling.kind='unit' AND sibling.id<>$3 AND state.status='active' AND state.parent_id=$1
                AND lower(regexp_replace(btrim(sibling.name),'[[:space:]]+',' ','g'))=
                    lower(regexp_replace(btrim($2),'[[:space:]]+',' ','g'))
            ) duplicate`,[parentId,name,row.node_id,row.effective_date]);
            nameConflict=Boolean(duplicate.rows[0]?.duplicate);
          }
        }
        if(versionConflict||moveConflict||nameConflict){
          const reason=nameConflict?'В этой ветке уже есть действующее подразделение с таким названием':moveConflict?'Подчинение изменилось после отправки проекта':'Версия или статус ветки изменились';
          await client.query(`UPDATE organization_change_requests SET status='conflicted',decided_by=$2,decided_at=now(),
            conflict_reason=$3 WHERE id=$1`,[id,actor.id,reason]);
          await client.query(`INSERT INTO organization_audit_events(request_id,node_id,actor_id,event_type,reason)
            VALUES ($1,$2,$3,'conflicted',$4)`,[id,row.node_id,actor.id,reason]);
        }else{
          if(row.action==='create'){
            const newId=`${row.new_kind}-${randomUUID()}`;
            await client.query(`INSERT INTO organization_nodes(id,name,kind,parent_id,snapshot_version) VALUES ($1,$2,$3,$4,$5)`,[newId,row.new_name,row.new_kind,row.node_id,approvedStructure.snapshotVersion]);
            await client.query(`INSERT INTO organization_node_versions (id,node_id,parent_id,status,effective_from,version,created_by,source_request_id) VALUES ($1,$2,$3,'active',$4,1,$5,$6)`,[randomUUID(),newId,row.node_id,row.effective_date,actor.id,id]);
            await client.query(`INSERT INTO hr_reference_entries (id,category,code,name_ru,name_tg,source_node_id,created_by,updated_by)
              VALUES ($1,$2,$3,$4,$5,$3,$6,$6)`,[randomUUID(),row.new_kind==='unit'?'department':'position',newId,row.new_name,row.new_name_tg,actor.id]);
          }
          if(row.action==='archive')await this.assertBranchEmpty(client,row.node_id,row.effective_date);
          if(row.action==='rename'||(row.action==='move'&&row.new_name)){
            await client.query('UPDATE organization_nodes SET name=$2,updated_at=now() WHERE id=$1',[row.node_id,row.new_name]);
            await client.query('UPDATE hr_reference_entries SET name_ru=$2,updated_at=now() WHERE source_node_id=$1',[row.node_id,row.new_name]);
          }
          if(row.action==='move')await client.query('UPDATE organization_nodes SET parent_id=$2,updated_at=now() WHERE id=$1',[row.node_id,row.new_parent_id]);
          if(row.action!=='create') await client.query(`UPDATE organization_node_versions SET effective_to=$2::date-1 WHERE id=$1`,[version.id,row.effective_date]);
          if(row.action!=='create') await client.query(`INSERT INTO organization_node_versions
            (id,node_id,parent_id,status,effective_from,version,created_by,source_request_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[randomUUID(),row.node_id,row.action==='move'?row.new_parent_id:version.parent_id,
            row.action==='archive'?'archived':'active',row.effective_date,version.version+1,actor.id,id]);
          const today=await this.today(client);const status=row.effective_date<=today?'applied':'approved';
          await client.query(`UPDATE organization_change_requests SET status=$2,decided_by=$3,decided_at=now(),
            order_number=$4,order_date=$5 WHERE id=$1`,[id,status,actor.id,input.orderNumber,input.orderDate]);
          const eventType=row.action==='rename'?'renamed':row.action==='move'?'moved':'approved';
          await client.query(`INSERT INTO organization_audit_events(request_id,node_id,actor_id,event_type)
            VALUES ($1,$2,$3,$4)`,[id,row.node_id,actor.id,eventType]);
          if(status==='applied')await client.query(`INSERT INTO organization_audit_events(request_id,node_id,actor_id,event_type)
            VALUES ($1,$2,$3,'applied')`,[id,row.node_id,actor.id]);
        }
      }
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    const result=await this.db.pool.query<RequestRow>(`${requestSelect} WHERE r.id=$1`,[id]);return publicRequest(result.rows[0]!);
  }
}
