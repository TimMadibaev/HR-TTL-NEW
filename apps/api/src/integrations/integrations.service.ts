import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { employeeStatusSchema,integrationEmployeeFieldSchema,integrationEmployeeSchema,
  type IntegrationEmployee,type IntegrationEmployeeField,type IntegrationEmployeesPage } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';
import { getConfig } from '../config';
import { decryptPii } from '../people/pii.crypto';
import type { IntegrationClientContext } from './integration.guard';
import { decodeIntegrationCursor,encodeIntegrationCursor } from './integration-cursor';

const fieldScope:Record<IntegrationEmployeeField,string>={
  id:'employees.read',fullName:'employees.fields.work',status:'employees.fields.work',
  primaryPositionId:'employees.fields.work',primaryPositionName:'employees.fields.work',
  totalFte:'employees.fields.work',secondaryCount:'employees.fields.work',birthDate:'employees.fields.personal',
  inn:'employees.fields.sensitive',passportSeries:'employees.fields.sensitive',passportNumber:'employees.fields.sensitive',
};
const fieldOrder=integrationEmployeeFieldSchema.options;

type EmployeeRow={id:string;full_name:string;status:'candidate'|'active'|'on_leave'|'suspended'|'terminated';birth_date:string;
  inn_ciphertext:string|null;passport_series_ciphertext:string|null;passport_number_ciphertext:string|null;
  primary_position_id:string|null;primary_position_name:string|null;total_fte:string;secondary_count:string};

@Injectable()
export class IntegrationsService {
  constructor(private readonly db:DatabaseService){}

  private async audit(clientId:string,eventType:'request_completed'|'request_denied',fields:IntegrationEmployeeField[],
    cursorSupplied:boolean,resultEmployeeIds:string[],reasonCode:string|null):Promise<void>{
    await this.db.pool.query(`INSERT INTO integration_audit_events
      (client_id,event_type,route,requested_fields,result_employee_ids,result_count,cursor_supplied,reason_code)
      VALUES ($1,$2,'/integrations/employees',$3,$4,cardinality($4::uuid[]),$5,$6)`,
    [clientId,eventType,fields,resultEmployeeIds,cursorSupplied,reasonCode]);
  }

  private parseFields(raw:string|undefined):IntegrationEmployeeField[]{
    if(raw===undefined||raw.trim()==='')return ['id'];
    if(raw.length>512)throw new BadRequestException('Список fields слишком велик');
    const values=raw.split(',').map((value)=>value.trim()).filter(Boolean);
    if(!values.length||new Set(values).size!==values.length)throw new BadRequestException('Поля должны быть уникальными');
    const parsed=values.map((value)=>integrationEmployeeFieldSchema.safeParse(value));
    if(parsed.some((value)=>!value.success))throw new BadRequestException('Запрошено неизвестное поле');
    const fields=fieldOrder.filter((field)=>values.includes(field));
    if(!fields.includes('id'))throw new BadRequestException('Поле id обязательно для пагинации');
    return fields;
  }

  private async positions(units:string[]):Promise<string[]|null>{
    const unique=[...new Set(units)];
    const nodes=await this.db.pool.query<{id:string;kind:'unit'|'position';parent_id:string|null}>(
      'SELECT id,kind,parent_id FROM organization_nodes');
    const byId=new Map(nodes.rows.map((node)=>[node.id,node]));
    if(unique.some((id)=>!byId.has(id)))return null;
    return nodes.rows.filter((node)=>node.kind==='position'&&unique.some((rootId)=>{
      const visited=new Set<string>();let current:string|null=node.id;
      while(current&&!visited.has(current)){
        if(current===rootId)return true;
        visited.add(current);current=byId.get(current)?.parent_id??null;
      }
      return false;
    })).map((node)=>node.id);
  }

  async employees(client:IntegrationClientContext,raw:{fields?:string;limit?:string;cursor?:string;status?:string})
    :Promise<IntegrationEmployeesPage>{
    let fields:IntegrationEmployeeField[]=[];const cursorSupplied=Boolean(raw.cursor);
    try{fields=this.parseFields(raw.fields);}catch(error){await this.audit(client.id,'request_denied',fields,cursorSupplied,[],'FIELDS_INVALID');throw error;}
    const missingScope=fields.find((field)=>!client.scopes.includes(fieldScope[field]));
    if(!client.scopes.includes('employees.read')||missingScope){
      await this.audit(client.id,'request_denied',fields,cursorSupplied,[],'SCOPE_DENIED');
      throw new ForbiddenException('Запрошенные поля не разрешены scope интеграции');
    }
    const limit=raw.limit===undefined?50:Number(raw.limit);
    if(!Number.isInteger(limit)||limit<1||limit>100){
      await this.audit(client.id,'request_denied',fields,cursorSupplied,[],'LIMIT_INVALID');
      throw new BadRequestException('limit должен быть от 1 до 100');
    }
    const status=raw.status===undefined?null:employeeStatusSchema.safeParse(raw.status);
    if(status!==null&&!status.success){
      await this.audit(client.id,'request_denied',fields,cursorSupplied,[],'STATUS_INVALID');
      throw new BadRequestException('Неизвестный статус сотрудника');
    }
    const normalizedStatus=status===null?null:status.data;
    const positions=await this.positions(client.allowedUnitIds);
    if(!positions?.length){
      await this.audit(client.id,'request_denied',fields,cursorSupplied,[],'UNIT_SCOPE_INVALID');
      throw new ForbiddenException('Организационная область интеграции недоступна');
    }
    const cursorContext={clientId:client.id,fields,status:normalizedStatus};let lastId:string|null=null;
    if(raw.cursor){
      try{lastId=decodeIntegrationCursor(raw.cursor,cursorContext);}
      catch(error){await this.audit(client.id,'request_denied',fields,true,[],'CURSOR_INVALID');throw error;}
    }
    const rows=await this.db.pool.query<EmployeeRow>(`SELECT e.id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) full_name,
      e.status,e.birth_date::text,e.inn_ciphertext,e.passport_series_ciphertext,e.passport_number_ciphertext,
      primary_assignment.position_id primary_position_id,
      coalesce(current_position.name,primary_assignment.position_name) primary_position_name,
      coalesce(stats.total_fte,0)::text total_fte,coalesce(stats.secondary_count,0)::text secondary_count
      FROM employees e
      JOIN LATERAL (SELECT a.position_id,a.position_name FROM appointments a
        JOIN personnel_change_drafts d ON d.id=a.draft_id WHERE a.employee_id=e.id AND a.kind='primary'
          AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
            OR (e.status='terminated' AND a.status='ended'))
        ORDER BY (a.status='active') DESC,(a.status='planned') DESC,a.effective_from DESC,a.id DESC LIMIT 1
      ) primary_assignment ON true
      LEFT JOIN organization_nodes current_position ON current_position.id=primary_assignment.position_id
      LEFT JOIN LATERAL (SELECT
        sum(a.fte) FILTER (WHERE a.status=CASE WHEN e.status='candidate' THEN 'planned' ELSE 'active' END) total_fte,
        count(*) FILTER (WHERE a.kind='secondary' AND a.status=CASE WHEN e.status='candidate' THEN 'planned' ELSE 'active' END) secondary_count
        FROM appointments a JOIN personnel_change_drafts d ON d.id=a.draft_id
        WHERE a.employee_id=e.id AND (a.status<>'planned' OR d.type='hire' AND d.status<>'rejected')
      ) stats ON true
      WHERE ($1::uuid IS NULL OR e.id>$1::uuid) AND ($2::text IS NULL OR e.status=$2)
        AND primary_assignment.position_id=ANY($3::text[])
      ORDER BY e.id LIMIT $4`,[lastId,normalizedStatus,positions,limit+1]);
    const hasMore=rows.rows.length>limit;const pageRows=rows.rows.slice(0,limit);const piiKey=getConfig().piiKey;
    const items=pageRows.map((row)=>{
      const result:Record<string,unknown>={};
      for(const field of fields)switch(field){
        case'id':result.id=row.id;break;case'fullName':result.fullName=row.full_name;break;case'status':result.status=row.status;break;
        case'primaryPositionId':result.primaryPositionId=row.primary_position_id;break;
        case'primaryPositionName':result.primaryPositionName=row.primary_position_name;break;
        case'totalFte':result.totalFte=Number(row.total_fte);break;case'secondaryCount':result.secondaryCount=Number(row.secondary_count);break;
        case'birthDate':result.birthDate=row.birth_date;break;
        case'inn':result.inn=decryptPii(piiKey,row.id,'inn',row.inn_ciphertext);break;
        case'passportSeries':result.passportSeries=decryptPii(piiKey,row.id,'passport_series',row.passport_series_ciphertext);break;
        case'passportNumber':result.passportNumber=decryptPii(piiKey,row.id,'passport_number',row.passport_number_ciphertext);break;
      }
      return integrationEmployeeSchema.parse(result) as IntegrationEmployee;
    });
    const nextCursor=hasMore?encodeIntegrationCursor(pageRows.at(-1)!.id,cursorContext):null;
    await this.audit(client.id,'request_completed',fields,cursorSupplied,pageRows.map((row)=>row.id),null);
    return {items,page:{limit,hasMore,nextCursor}};
  }
}
