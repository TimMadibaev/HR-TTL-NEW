import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { hrOrganizationProfileSchema, hrReferenceCatalogSchema, hrReferenceEntrySchema, type AuthUser, type HrReferenceCategory, type HrReferenceEntry, type HrOrganizationProfile } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';
import { validateUpload } from '../documents/file-validation';
import { scanWithClamd } from '../documents/clamd';
import { getConfig } from '../config';
import { ServiceUnavailableException } from '@nestjs/common';

const categories: HrReferenceCategory[] = ['department','position','city','office','marital_status','driver_license_category'];
type EntryRow = { id:string; category:HrReferenceCategory; code:string; name_ru:string; name_tg:string|null; name_en:string|null; source_node_id:string|null; sort_order:number; is_active:boolean; created_at:Date; updated_at:Date; usage_count:string };
const entrySelect = `SELECT e.id,e.category,e.code,e.name_ru,e.name_tg,e.name_en,e.source_node_id,e.sort_order,e.is_active,e.created_at,e.updated_at,
  CASE WHEN e.category='position' THEN (SELECT count(*)::text FROM staffing_slots s WHERE s.position_id=e.source_node_id)
       WHEN e.category='department' THEN (SELECT count(*)::text FROM organization_nodes n WHERE n.parent_id=e.source_node_id AND n.kind='position')
       WHEN e.category='city' THEN (SELECT count(*)::text FROM employee_profiles p WHERE p.work_city=e.code)
       WHEN e.category='office' THEN (SELECT count(*)::text FROM employee_profiles p WHERE p.work_office=e.code)
       ELSE '0' END AS usage_count FROM hr_reference_entries e`;

function publicEntry(row: EntryRow): HrReferenceEntry { return hrReferenceEntrySchema.parse({ id:row.id, category:row.category, code:row.code, nameRu:row.name_ru, nameTg:row.name_tg, nameEn:row.name_en, sourceNodeId:row.source_node_id, sortOrder:row.sort_order, isActive:row.is_active, usageCount:Number(row.usage_count ?? 0), createdAt:row.created_at.toISOString(), updatedAt:row.updated_at.toISOString() }); }

@Injectable()
export class HrReferencesService {
  constructor(private readonly db: DatabaseService) {}
  async uploadLogo(file:Express.Multer.File,actorId:string):Promise<HrOrganizationProfile> {
    if(!file.buffer.length || file.buffer.length>2097152 || !['image/png','image/jpeg'].includes(file.mimetype))
      throw new BadRequestException('Выберите PNG или JPG размером до 2 МБ');
    const mime=validateUpload(file.originalname,file.mimetype,file.buffer);
    const config=getConfig();
    let clean=false;
    try {clean=(await scanWithClamd(file.buffer,config.clamdHost,config.clamdPort))==='clean';}
    catch {throw new ServiceUnavailableException('Проверка файла временно недоступна. Повторите загрузку.');}
    if(!clean) throw new BadRequestException('Файл не прошёл проверку безопасности');
    await this.db.pool.query(`UPDATE hr_organization_profile SET logo_content=$1,logo_mime=$2,
      logo_url=$3,updated_at=now(),updated_by=$4 WHERE id=1`,
      [file.buffer,mime,`/api/v1/organization-brand/logo?v=${randomUUID()}`,actorId]);
    return this.profile();
  }
  async logo():Promise<{content:Buffer;mime:string}> {
    const result=await this.db.pool.query('SELECT logo_content,logo_mime FROM hr_organization_profile WHERE id=1');
    const row=result.rows[0];
    if(!row?.logo_content) throw new NotFoundException('Логотип не загружен');
    return {content:row.logo_content,mime:row.logo_mime};
  }
  assertManager(user: AuthUser): void { if (!['platform_admin','hr_admin'].includes(user.role)) throw new ForbiddenException('Справочники доступны администратору и руководителю HR'); }

  async syncOrganizationNodes(): Promise<void> {
    const nodes = await this.db.pool.query<{id:string;name:string;kind:'unit'|'position'}>(`SELECT id,name,kind FROM organization_nodes`);
    for (const node of nodes.rows) await this.db.pool.query(`INSERT INTO hr_reference_entries(id,category,code,name_ru,source_node_id) SELECT $1,$2,$3,$4,$3 WHERE NOT EXISTS (SELECT 1 FROM hr_reference_entries WHERE source_node_id=$3)`, [randomUUID(), node.kind === 'unit' ? 'department' : 'position', node.id, node.name]);
  }

  async catalog(category: HrReferenceCategory): Promise<{ category:HrReferenceCategory; items:HrReferenceEntry[]; total:number }> {
    if (!categories.includes(category)) throw new BadRequestException('Неизвестный раздел справочника');
    await this.syncOrganizationNodes();
    const result = await this.db.pool.query<EntryRow>(`SELECT id,category,code,name_ru,name_tg,name_en,source_node_id,sort_order,is_active,created_at,updated_at,'0'::text AS usage_count FROM hr_reference_entries WHERE category=$1 AND is_active=true ORDER BY sort_order,lower(name_ru)`, [category]);
    return hrReferenceCatalogSchema.parse({ category, items:result.rows.map(publicEntry), total:result.rowCount });
  }

  async profile(): Promise<HrOrganizationProfile> {
    const result = await this.db.pool.query(`SELECT id,legal_name_ru,legal_name_tg,legal_name_en,short_name,legal_form,tax_id,registration_no,address_ru,address_tg,address_en,phone,email,website,logo_url,logo_alt,updated_at FROM hr_organization_profile WHERE id=1`);
    return hrOrganizationProfileSchema.parse(this.publicProfile(result.rows[0]!));
  }

  private publicProfile(row:Record<string,unknown>): HrOrganizationProfile { return { id:1, legalNameRu:String(row.legal_name_ru ?? ''), legalNameTg:String(row.legal_name_tg ?? ''), legalNameEn:String(row.legal_name_en ?? ''), shortName:String(row.short_name ?? ''), legalForm:row.legal_form as string|null, taxId:row.tax_id as string|null, registrationNo:row.registration_no as string|null, addressRu:row.address_ru as string|null, addressTg:row.address_tg as string|null, addressEn:row.address_en as string|null, phone:row.phone as string|null, email:row.email as string|null, website:row.website as string|null, logoUrl:row.logo_url as string|null, logoAlt:row.logo_alt as string|null, updatedAt:(row.updated_at as Date).toISOString() }; }

  async upsert(input: { category:HrReferenceCategory; code:string; nameRu:string; nameTg?:string|null; nameEn?:string|null; sortOrder?:number }, actorId:string): Promise<HrReferenceEntry> {
    const code=input.code.trim(); const nameRu=input.nameRu.trim(); if (!code || !nameRu) throw new BadRequestException('Укажите код и название');
    const result = await this.db.pool.query<EntryRow>(`${entrySelect} WHERE e.category=$1 AND lower(e.code)=lower($2) LIMIT 1`, [input.category, code]);
    const previous=result.rows[0];
    const client=await this.db.pool.connect();
    try { await client.query('BEGIN');
      let row:EntryRow;
      if (previous) { const updated=await client.query<EntryRow>(`${entrySelect} WHERE false`); void updated; const response=await client.query(`UPDATE hr_reference_entries SET name_ru=$1,name_tg=$2,name_en=$3,sort_order=$4,is_active=true,updated_at=now(),updated_by=$5 WHERE id=$6 RETURNING *`,[nameRu,input.nameTg||null,input.nameEn||null,input.sortOrder??0,actorId,previous.id]); row={...previous,name_ru:nameRu,name_tg:input.nameTg||null,name_en:input.nameEn||null,sort_order:input.sortOrder??0,is_active:true,updated_at:new Date(),usage_count:previous.usage_count}; void response; }
      else { const inserted=await client.query<EntryRow>(`INSERT INTO hr_reference_entries(id,category,code,name_ru,name_tg,name_en,sort_order,created_by,updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *, '0'::text AS usage_count`,[randomUUID(),input.category,code,nameRu,input.nameTg||null,input.nameEn||null,input.sortOrder??0,actorId]); row=inserted.rows[0]!; }
      if(previous?.source_node_id) await client.query(`UPDATE organization_nodes SET name=$1,updated_at=now() WHERE id=$2`,[nameRu,previous.source_node_id]);
      await client.query(`INSERT INTO hr_reference_audit_events(entry_id,actor_id,event_type,before_data,after_data) VALUES ($1,$2,$3,$4,$5)`,[row.id,actorId,previous?'updated':'created',previous?JSON.stringify(previous):null,JSON.stringify(row)]);
      await client.query('COMMIT');
      const fresh=await this.db.pool.query<EntryRow>(`${entrySelect} WHERE e.id=$1`,[row.id]); return publicEntry(fresh.rows[0]!);
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async archive(id:string, actorId:string):Promise<void> { const client=await this.db.pool.connect(); try { await client.query('BEGIN'); const result=await client.query(`UPDATE hr_reference_entries SET is_active=false,updated_at=now(),updated_by=$2 WHERE id=$1 AND is_active=true RETURNING *`,[id,actorId]); if(!result.rowCount) throw new NotFoundException('Элемент справочника не найден'); await client.query(`INSERT INTO hr_reference_audit_events(entry_id,actor_id,event_type,before_data,after_data) VALUES ($1,$2,'archived',$3,'{}')`,[id,actorId,JSON.stringify(result.rows[0])]); await client.query('COMMIT'); } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); } }

  async updateProfile(input: Record<string,unknown>, actorId:string):Promise<HrOrganizationProfile> { const fields=['legalNameRu','legalNameTg','legalNameEn','shortName','legalForm','taxId','registrationNo','addressRu','addressTg','addressEn','phone','email','website','logoUrl','logoAlt']; const values=fields.map((field)=>input[field] ?? null); if(!String(values[0]??'').trim()||!String(values[1]??'').trim()||!String(values[2]??'').trim()||!String(values[3]??'').trim()) throw new BadRequestException('Укажите названия организации на трёх языках и короткое название'); const result=await this.db.pool.query(`UPDATE hr_organization_profile SET legal_name_ru=$1,legal_name_tg=$2,legal_name_en=$3,short_name=$4,legal_form=$5,tax_id=$6,registration_no=$7,address_ru=$8,address_tg=$9,address_en=$10,phone=$11,email=$12,website=$13,logo_url=$14,logo_alt=$15,updated_at=now(),updated_by=$16 WHERE id=1 RETURNING *`,[...values,actorId]); return this.profileFromRow(result.rows[0]!); }
  private profileFromRow(row:Record<string,unknown>):HrOrganizationProfile { return this.publicProfile(row); }
}
