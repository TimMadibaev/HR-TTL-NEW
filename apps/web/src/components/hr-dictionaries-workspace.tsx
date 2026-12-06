'use client';

import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBook, faBuilding, faFloppyDisk, faGlobe, faPen, faPlus, faRotateLeft, faRotateRight, faTrash, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, CreateOrganizationChangeRequest, HrOrganizationProfile, HrReferenceCategory, HrReferenceEntry, HrReferenceUpsert, OrganizationNode, OrganizationTree, StaffingChangeRequest, StaffingSlot } from '@ttl-hr/contracts';
import { createOrganizationChangeRequest, decideOrganizationChangeRequest, getOrganizationTree } from '@/lib/api';
import { getAdminApprovalPolicy } from '@/lib/admin-approval-policy';
import { getHrOrganizationProfile, getHrReferenceCatalog, archiveHrReference, updateHrOrganizationProfile, upsertHrReference } from '@/lib/hr-references';
import { EmployeeShell } from './employee-shell';
import { BRAND_CHANGED } from './organization-brand';
import { OrganizationLogoUpload } from './organization-logo-upload';
import { referenceRows, type HrReferenceRow } from '@/lib/hr-reference-rows';
import { createStaffingChangeRequest, decideStaffingChangeRequest, getStaffing, getStaffingChangeRequests } from '@/lib/staffing';
import { planPositionStaffingCount, positionStaffingState } from '@/lib/position-staffing-count';
import { canMoveOrganizationNode, departmentHierarchyRows } from '@/lib/department-hierarchy';
import { DepartmentHierarchy } from './department-hierarchy';
import Link from 'next/link';

const categoryLabels:Record<HrReferenceCategory,string>={department:'Отделы и департаменты',position:'Должности',city:'Города',office:'Офисы',marital_status:'Семейное положение',driver_license_category:'Категории водительских прав'};
const categories:HrReferenceCategory[]=['department','position','city','office','marital_status','driver_license_category'];
const isStructureCategory=(category:HrReferenceCategory):category is 'department'|'position'=>category==='department'||category==='position';
const alphabetical=new Intl.Collator('ru',{sensitivity:'base',numeric:true});
const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());
function structureUnits(nodes:OrganizationNode[]):Array<{id:string;name:string}>{
  return nodes.flatMap((node)=>node.effectiveStatus==='active'
    ?[...(node.kind==='unit'?[{id:node.id,name:node.name}]:[]),...structureUnits(node.children)]:[])
    .sort((a,b)=>alphabetical.compare(a.name,b.name));
}
function positionParents(nodes:OrganizationNode[]):Array<{id:string;name:string}>{
  return nodes.flatMap((node)=>node.effectiveStatus==='active'
    ?[{id:node.id,name:node.id==='ceo'?`${node.name} · прямое подчинение`:node.name},...positionParents(node.children)]:[])
    .sort((a,b)=>alphabetical.compare(a.name,b.name));
}
function parentOf(nodes:OrganizationNode[],nodeId:string,parentId:string|null=null):string|null|undefined{
  for(const node of nodes){
    if(node.id===nodeId)return parentId;
    const found=parentOf(node.children,nodeId,node.id);
    if(found!==undefined)return found;
  }
  return undefined;
}
function nodeById(nodes:OrganizationNode[],id:string):OrganizationNode|undefined{
  for(const node of nodes){if(node.id===id)return node;const child=nodeById(node.children,id);if(child)return child;}
  return undefined;
}

function EntryForm({entry,category,busy,direct,units,parentId,staffingSlots,staffingRequests,onSubmit,onCancel}:{entry:HrReferenceEntry|null;category:HrReferenceCategory;busy:boolean;direct:boolean;units:Array<{id:string;name:string}>;parentId:string|null;staffingSlots:StaffingSlot[];staffingRequests:StaffingChangeRequest[];onSubmit:(value:HrReferenceUpsert,basis:string,newParentId:string|null,targetCount:number,effectiveDate:string,orderNumber:string,orderDate:string)=>void;onCancel:()=>void}){
  const structured=isStructureCategory(category);
  const [nameRu,setNameRu]=useState(entry?.nameRu??'');
  const [nameTg,setNameTg]=useState(entry?.nameTg??'');
  const [selectedParentId,setSelectedParentId]=useState(parentId??'');
  const renaming=structured&&Boolean(entry)&&nameRu.trim()!==entry?.nameRu;
  const moving=category==='position'&&Boolean(entry)&&entry?.sourceNodeId!=='ceo'&&selectedParentId!==parentId;
  const structuralChange=renaming||moving;
  const staffing=entry?.sourceNodeId&&category==='position'?positionStaffingState(entry.sourceNodeId,staffingSlots,staffingRequests):null;
  const [targetCountText,setTargetCountText]=useState(String(staffing?.current.length??0));
  const targetCount=targetCountText===''?null:Number(targetCountText);
  const occupiedCount=staffing?.current.filter((slot)=>slot.vacantFte<slot.plannedFte-0.0001).length??0;
  const countDifference=staffing&&targetCount!==null?targetCount-staffing.current.length:0;
  const countChange=countDifference!==0;
  const translationChanged=structured&&Boolean(entry)&&nameTg.trim()!==(entry?.nameTg??'');
  return <form className="dictionary-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);const submittedNameRu=String(data.get('nameRu')??'').trim();
    const newCode=category==='driver_license_category'&&/^[A-Za-z0-9]{1,8}$/.test(submittedNameRu)?submittedNameRu.toUpperCase():`${category}-${crypto.randomUUID()}`;
    onSubmit({category,code:structured?entry?.code??'':entry?.code??newCode,nameRu:submittedNameRu,nameTg:String(data.get('nameTg')??'').trim()||null,...(structured?{}:{nameEn:entry?.nameEn??null,sortOrder:entry?.sortOrder??0})},String(data.get('basis')??'').trim(),category==='position'&&entry?.sourceNodeId!=='ceo'?selectedParentId:null,targetCount??0,String(data.get('effectiveDate')??localDate()),String(data.get('orderNumber')??'').trim(),String(data.get('orderDate')??''));}}>
    <label>Название (русский)<input name="nameRu" value={structured?nameRu:undefined} defaultValue={structured?undefined:entry?.nameRu??''} onChange={structured?(event)=>setNameRu(event.target.value):undefined} required minLength={structured?2:1} maxLength={structured?200:240} /></label>
    <label>Название (таджикский)<input name="nameTg" value={nameTg} onChange={(event)=>setNameTg(event.target.value)} maxLength={240} /></label>
    {category==='position'&&entry&&entry.sourceNodeId!=='ceo'&&<label>Подчинение<select name="parentId" value={selectedParentId} onChange={(event)=>setSelectedParentId(event.target.value)} required><option value="" disabled>Выберите руководителя или подразделение</option>{units.map((unit)=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>}
    {staffing&&<div className="dictionary-staffing-control"><label>Количество штатных единиц<input name="targetCount" type="number" min={occupiedCount} max={500} step={1} required value={targetCountText} onChange={(event)=>setTargetCountText(event.target.value)} disabled={staffing.pending.length>0}/></label><p className="detail-muted">Сейчас: {staffing.current.length}. Занято: {occupiedCount}. Свободно: {staffing.current.length-occupiedCount}.</p><p className="detail-muted">{staffing.pending.length?`Незавершённых проектов: ${staffing.pending.length}. Новое количество можно задать после их завершения.`:countDifference>0?`Будет создано ${countDifference} новых штатных единиц. ${direct?'Администратор применит изменения по приказу.':'Каждая единица будет отправлена директору отдельным проектом.'}`:countDifference<0?`Будет закрыто ${Math.abs(countDifference)} свободных штатных единиц. ${direct?'Администратор применит изменения по приказу.':'Каждая единица будет отправлена директору отдельным проектом.'}`:'Укажите новое количество, чтобы увидеть план изменения.'}</p></div>}
    {(structuralChange||countChange)&&<><label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label><label>Основание изменения<textarea name="basis" required minLength={3} maxLength={2000} rows={3} placeholder="Например, приказ об изменении штатного расписания" /></label></>}
    {countChange&&direct&&<div className="dictionary-form-grid"><label>Номер приказа<input name="orderNumber" required maxLength={100}/></label><label>Дата приказа<input name="orderDate" type="date" defaultValue={localDate()} required/></label></div>}
    {structured&&<p className="detail-muted">Таджикское название сохраняется сразу. {structuralChange?(direct?'Изменение структуры применится после сохранения.':'Изменение структуры вступит в силу после утверждения генеральным директором.'):'Смена подразделения или русского названия потребует основания.'}</p>}
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button><button className="primary-button" type="submit" disabled={busy||(category==='position'&&Boolean(entry)&&entry?.sourceNodeId!=='ceo'&&!selectedParentId)||(countChange&&(structuralChange||translationChanged))}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true" />{busy?'Сохраняем…':countChange?'Подготовить изменение штата':structuralChange?(direct?'Сохранить и применить':'Сохранить и отправить директору'):'Сохранить'}</button></div>
    {countChange&&(structuralChange||translationChanged)&&<p className="field-error" role="alert">Сначала сохраните изменение количества отдельно от названия и подразделения.</p>}
  </form>;
}

function PositionGroupRenameForm({row,busy,direct,onSubmit,onCancel}:{row:HrReferenceRow;busy:boolean;direct:boolean;
  onSubmit:(input:{nameRu:string;nameTg:string|null;changeTg:boolean;effectiveDate:string;basis:string})=>void;onCancel:()=>void}){
  const [nameRu,setNameRu]=useState(row.nameRu);
  const [nameTg,setNameTg]=useState(row.nameTg??'');
  const renaming=nameRu.trim()!==row.nameRu;
  const changingTg=row.translationConflict?nameTg.trim().length>0:nameTg.trim()!==(row.nameTg??'');
  const activeCount=row.entries.filter((entry)=>entry.isActive).length;
  return <form className="dictionary-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);
    onSubmit({nameRu:nameRu.trim(),nameTg:nameTg.trim()||null,changeTg:changingTg,
      effectiveDate:String(data.get('effectiveDate')??localDate()),basis:String(data.get('basis')??'').trim()});}}>
    <p className="detail-muted">Изменение коснётся {activeCount} действующих веток этой должности. Штатные единицы и сотрудники сохранятся.</p>
    <label>Название (русский)<input name="nameRu" value={nameRu} onChange={(event)=>setNameRu(event.target.value)} required minLength={2} maxLength={200}/></label>
    <label>Название (таджикский)<input name="nameTg" value={nameTg} onChange={(event)=>setNameTg(event.target.value)} maxLength={240}/></label>
    {row.translationConflict&&<p className="detail-muted">В ветках разные таджикские названия. Оставьте поле пустым, чтобы сохранить их, или укажите единый перевод.</p>}
    {renaming&&<><label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label>
      <label>Основание изменения<textarea name="basis" required minLength={3} maxLength={2000} rows={3} placeholder="Например, приказ об изменении штатного расписания"/></label>
      <p className="detail-muted">{direct?'Администратор применит название в каждой ветке с указанной даты.':'Для каждой ветки будет создан проект на утверждение генеральному директору.'}</p></>}
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" type="submit" disabled={busy||!activeCount||(!renaming&&!changingTg)}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true"/>{busy?'Сохраняем…':renaming?(direct?'Сохранить во всех ветках':'Отправить директору'):'Сохранить перевод'}</button></div>
  </form>;
}

function PositionGroupArchiveForm({row,busy,direct,onSubmit,onCancel}:{row:HrReferenceRow;busy:boolean;direct:boolean;
  onSubmit:(input:{effectiveDate:string;basis:string})=>void;onCancel:()=>void}){
  const active=row.entries.filter((entry)=>entry.isActive);
  const occupied=active.reduce((count,entry)=>count+entry.usageCount,0);
  return <form className="dictionary-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);
    onSubmit({effectiveDate:String(data.get('effectiveDate')),basis:String(data.get('basis')??'').trim()});}}>
    <p>«{row.nameRu}» будет удалена из действующего справочника во всех {active.length} ветках. История сохранится.</p>
    <ul className="dictionary-group-branches">{active.map((entry)=><li key={entry.id}>{entry.parentName??'Без подразделения'} · штатных единиц: {entry.usageCount}</li>)}</ul>
    {occupied>0&&<p className="field-error" role="alert">Сначала закройте штатные единицы ({occupied}) в разделе «Штат и вакансии». После этого должность можно удалить.</p>}
    <label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label>
    <label>Основание<textarea name="basis" required minLength={3} maxLength={2000} rows={3}/></label>
    <p className="detail-muted">{direct?'Администратор применит архивирование по каждой ветке с указанной даты.':'По каждой ветке будет создан проект на утверждение генеральному директору.'}</p>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" type="submit" disabled={busy||occupied>0||active.length===0}>{busy?'Сохраняем…':direct?'Удалить из действующих списков':'Отправить директору'}</button></div>
  </form>;
}

function StructureCreateForm({category,units,busy,direct,onSubmit,onCancel}:{category:'department'|'position';units:Array<{id:string;name:string}>;busy:boolean;direct:boolean;
  onSubmit:(input:CreateOrganizationChangeRequest)=>void;onCancel:()=>void}){
  return <form className="dictionary-form" onSubmit={(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    onSubmit({nodeId:String(data.get('parentId')),action:'create',newKind:category==='department'?'unit':'position',
      newName:String(data.get('nameRu')).trim(),newNameTg:String(data.get('nameTg')??'').trim(),
      effectiveDate:String(data.get('effectiveDate')),basis:String(data.get('basis')).trim(),idempotencyKey:`dict-${crypto.randomUUID()}`});
  }}>
    <label>{category==='position'?'Подчинение':'Родительское подразделение'}<select name="parentId" required defaultValue=""><option value="" disabled>{category==='position'?'Выберите руководителя или подразделение':'Выберите подразделение'}</option>
      {units.map((unit)=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>
    {category==='position'&&<p className="detail-muted">Если должность с таким названием уже есть, увеличьте количество штатных единиц в её карточке.</p>}
    <label>Название (русский)<input name="nameRu" required minLength={2} maxLength={200}/></label>
    <label>Название (таджикский)<input name="nameTg" maxLength={240}/></label>
    <label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label>
    <label>Основание<textarea name="basis" required minLength={3} maxLength={2000} rows={3} placeholder="Например, приказ об изменении структуры"/></label>
    <p className="detail-muted">Новый элемент появится в справочнике {direct?'после сохранения и наступления указанной даты':'после утверждения директором и наступления указанной даты'}.</p>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" type="submit" disabled={busy||!units.length}><FontAwesomeIcon icon={faPlus} aria-hidden="true"/>{busy?'Сохраняем…':direct?'Применить изменение':'Отправить директору'}</button></div>
  </form>;
}

function StructureArchiveForm({entry,hasChildren,busy,direct,onSubmit,onCancel}:{entry:HrReferenceEntry;hasChildren:boolean;busy:boolean;direct:boolean;
  onSubmit:(input:CreateOrganizationChangeRequest)=>void;onCancel:()=>void}){
  const restoring=!entry.isActive;
  return <form className="dictionary-form" onSubmit={(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    onSubmit({nodeId:entry.sourceNodeId!,action:restoring?'restore':'archive',effectiveDate:String(data.get('effectiveDate')),
      basis:String(data.get('basis')).trim(),idempotencyKey:`dict-${crypto.randomUUID()}`});
  }}>
    <p>«{entry.nameRu}» {restoring?'будет восстановлено':'будет удалено из действующих списков'} {direct?'после сохранения и наступления указанной даты':'после утверждения генеральным директором'}. История сохранится.</p>
    {!restoring&&hasChildren&&<p className="field-error">Вместе с этой веткой из действующей структуры исчезнут подчинённые элементы. Чтобы сохранить их, сначала переместите их в другую ветку.</p>}
    <label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label>
    <label>Основание<textarea name="basis" required minLength={3} maxLength={2000} rows={3}/></label>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':direct?'Применить изменение':'Отправить директору'}</button></div>
  </form>;
}

function DepartmentMoveForm({node,tree,initialParentId,busy,direct,onSubmit,onCancel}:{node:OrganizationNode;tree:OrganizationTree;initialParentId:string;busy:boolean;direct:boolean;
  onSubmit:(input:CreateOrganizationChangeRequest)=>void;onCancel:()=>void}){
  const targets=departmentHierarchyRows(tree.roots).filter((row)=>canMoveOrganizationNode(tree.roots,node.id,row.node.id));
  return <form className="dictionary-form" onSubmit={(event)=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    onSubmit({nodeId:node.id,action:'move',newParentId:String(data.get('newParentId')),effectiveDate:String(data.get('effectiveDate')),
      basis:String(data.get('basis')).trim(),idempotencyKey:`dict-move-${crypto.randomUUID()}`});
  }}>
    <p className="detail-muted">«{node.name}» и все вложенные элементы перейдут в выбранную ветку. Назначения сотрудников сохранятся.</p>
    <label>Новое подчинение<select name="newParentId" defaultValue={initialParentId} required><option value="" disabled>Выберите руководителя или подразделение</option>
      {targets.map(({node:target,depth})=><option key={target.id} value={target.id}>{'　'.repeat(Math.min(depth,5))}{target.name}{target.kind==='position'?' · руководитель':''}</option>)}</select></label>
    <label>Дата вступления в силу<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label>
    <label>Основание изменения<textarea name="basis" required minLength={3} maxLength={2000} rows={3} placeholder="Например, приказ об изменении структуры"/></label>
    <p className="detail-muted">{direct?'Администратор применит перенос с указанной даты.':'Перенос вступит в силу после утверждения генеральным директором и наступления указанной даты.'}</p>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" type="submit" disabled={busy||!targets.length}>{busy?'Сохраняем…':direct?'Сохранить перенос':'Отправить директору'}</button></div>
  </form>;
}

function ProfileForm({profile,busy,onSubmit}:{profile:HrOrganizationProfile;busy:boolean;onSubmit:(value:Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>)=>void}){
  const groups:{title:string;fields:[keyof HrOrganizationProfile,string][]}[]=[
    {title:'Названия',fields:[['legalNameRu','Полное название (русский)'],['legalNameTg','Полное название (таджикский)'],['shortName','Короткое название']]},
    {title:'Адрес',fields:[['addressRu','Адрес (русский)'],['addressTg','Адрес (таджикский)']]},
    {title:'Контакты',fields:[['phone','Телефон'],['email','Электронная почта'],['website','Сайт']]},
  ];
  return <form className="dictionary-profile-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);const input:Record<string,string|null>={legalNameEn:profile.legalNameEn,addressEn:profile.addressEn,legalForm:profile.legalForm,taxId:profile.taxId,registrationNo:profile.registrationNo,logoAlt:profile.logoAlt,logoUrl:profile.logoUrl};for(const group of groups)for(const [key] of group.fields)input[key]=String(data.get(key)??'').trim()||null;onSubmit(input as Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>);}}>
    {groups.map((group)=><fieldset className="dictionary-profile-group" key={group.title}><legend>{group.title}</legend><div className="dictionary-profile-grid">{group.fields.map(([key,label])=><label key={key}>{label}<input name={key} defaultValue={profile[key]??''} maxLength={1000} required={key==='legalNameRu'||key==='legalNameTg'||key==='shortName'} type={key==='email'?'email':key==='website'?'url':key==='phone'?'tel':'text'} /></label>)}</div></fieldset>)}
    <div className="dictionary-profile-actions"><button className="primary-button" type="submit" disabled={busy}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true" />{busy?'Сохраняем…':'Сохранить профиль'}</button></div>
  </form>;
}

export function HrDictionariesContent({session}:{session:AuthSession}){
  const [direct,setDirect]=useState(false);
  const [section,setSection]=useState('catalog');
  useEffect(()=>{
    const sync=()=>setSection(window.location.hash==='#organization-profile'?'organization':'catalog');
    sync();window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);
  },[]);
  const [category,setCategory]=useState<HrReferenceCategory>('department'); const [items,setItems]=useState<HrReferenceEntry[]>([]); const [hierarchy,setHierarchy]=useState<OrganizationTree|null>(null); const [profile,setProfile]=useState<HrOrganizationProfile|null>(null); const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [error,setError]=useState<string|null>(null); const [notice,setNotice]=useState<string|null>(null); const [editing,setEditing]=useState<HrReferenceEntry|null>(null); const [positionGroup,setPositionGroup]=useState<HrReferenceRow|null>(null); const [archiveGroup,setArchiveGroup]=useState<HrReferenceRow|null>(null); const [groupRenameKey,setGroupRenameKey]=useState(''); const [groupArchiveKey,setGroupArchiveKey]=useState(''); const [editParentId,setEditParentId]=useState<string|null>(null); const [staffingSlots,setStaffingSlots]=useState<StaffingSlot[]>([]); const [staffingRequests,setStaffingRequests]=useState<StaffingChangeRequest[]>([]); const [renameKey,setRenameKey]=useState(''); const [dialogOpen,setDialogOpen]=useState(false); const [archiveTarget,setArchiveTarget]=useState<HrReferenceEntry|null>(null); const [movingNode,setMovingNode]=useState<OrganizationNode|null>(null); const [moveParentId,setMoveParentId]=useState(''); const [units,setUnits]=useState<Array<{id:string;name:string}>>([]); const [showArchived,setShowArchived]=useState(false); const [profileBusy,setProfileBusy]=useState(false); const [page,setPage]=useState(1); const [expandedGroup,setExpandedGroup]=useState<string|null>(null); const pageSize=18;
  const [leadershipEntries,setLeadershipEntries]=useState<HrReferenceEntry[]>([]);
  useEffect(()=>{void getAdminApprovalPolicy().then((enabled)=>setDirect(enabled&&session.user.role==='platform_admin')).catch(()=>setError('Не удалось загрузить настройку согласования.'));},[session.user.role]);
  async function refresh(nextCategory=category){setLoading(true);setError(null);try{const [catalog,org,tree,leaders]=await Promise.all([getHrReferenceCatalog(nextCategory,true),profile?Promise.resolve(profile):getHrOrganizationProfile(),nextCategory==='department'?getOrganizationTree():Promise.resolve(null),nextCategory==='department'?getHrReferenceCatalog('position',true):Promise.resolve(null)]);setItems(catalog.items);setProfile(org);if(tree)setHierarchy(tree);if(leaders)setLeadershipEntries(leaders.items);setPage(1);setExpandedGroup(null);}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить справочники.');}finally{setLoading(false);}}
  // Initial synchronization loads the protected catalog and organization profile.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(()=>{void refresh();},[category]);
  const sorted=useMemo(()=>referenceRows(category,items.filter((item)=>showArchived||item.isActive)),[category,items,showArchived]);
  const pages=Math.max(1,Math.ceil(sorted.length/pageSize)); const visible=useMemo(()=>sorted.slice((page-1)*pageSize,page*pageSize),[sorted,page]);
  async function saveEntry(input:HrReferenceUpsert,basis:string,newParentId:string|null,targetCount:number,effectiveDate:string,orderNumber:string,orderDate:string){
    setBusy(true);setError(null);setNotice(null);
    const selectedCategory=editing?.category??category;
    const structured=isStructureCategory(selectedCategory);
    const renaming=structured&&Boolean(editing)&&input.nameRu!==editing?.nameRu;
    const moving=selectedCategory==='position'&&Boolean(editing)&&Boolean(newParentId)&&newParentId!==editParentId;
    const translationChanged=structured&&Boolean(editing)&&input.nameTg!==editing?.nameTg;
    let translationSaved=false;let requestCreated=false;
    try{
      if(selectedCategory==='position'&&editing?.sourceNodeId){
        const currentCount=positionStaffingState(editing.sourceNodeId,staffingSlots,staffingRequests).current.length;
        if(targetCount!==currentCount){
          if(renaming||moving||translationChanged)throw new Error('Сначала сохраните количество отдельно от названия и подразделения.');
          const projects=planPositionStaffingCount({positionId:editing.sourceNodeId,targetCount,effectiveDate,basis,
            slots:staffingSlots,requests:staffingRequests,idempotencyKey:renameKey});
          let completed=0;let prepared=0;
          try{for(const project of projects){const created=await createStaffingChangeRequest(project,session.csrfToken);prepared++;
            if(direct)await decideStaffingChangeRequest(created.id,{decision:'approve',orderNumber,orderDate},session.csrfToken);
            completed++;}}
          catch(cause){const message=cause instanceof Error?cause.message:'Не удалось создать проект.';
            const latest=await getStaffingChangeRequests().catch(()=>null);if(latest)setStaffingRequests(latest.items);
            throw new Error(prepared?`Подготовлено проектов: ${prepared} из ${projects.length}, завершено решений: ${completed}. Проверьте раздел «Штат и вакансии». ${message}`:message);}
          const latest=await getStaffingChangeRequests();setStaffingRequests(latest.items);
          setDialogOpen(false);setEditing(null);await refresh();
          setNotice(direct?`Утверждено изменений штатного расписания: ${projects.length}. Новое количество вступит в силу с указанной даты.`:`Подготовлено проектов изменения штатного расписания: ${projects.length}. Они ожидают решения в разделе «Штат и вакансии».`);
          return;
        }
      }
      if(!structured||translationChanged){
        await upsertHrReference(renaming?{...input,nameRu:editing!.nameRu}:input,session.csrfToken);
        translationSaved=Boolean(translationChanged);
      }
      let decisionStatus:string|null=null;
      if(renaming||moving){
        if(!editing?.sourceNodeId)throw new Error('Не найдена ветка структуры для изменения.');
        const request=await createOrganizationChangeRequest({nodeId:editing.sourceNodeId,action:moving?'move':'rename',...(renaming?{newName:input.nameRu}:{}),...(moving?{newParentId:newParentId!}:{}),
          effectiveDate,basis,idempotencyKey:renameKey},session.csrfToken);
        requestCreated=true;
        if(direct)decisionStatus=(await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken)).status;
      }
      setDialogOpen(false);setEditing(null);await refresh();
      setNotice(renaming||moving?(direct?decisionStatus==='conflicted'?'Изменение не применено: версия структуры изменилась. Проверьте проект в разделе «Структура компании».':decisionStatus==='approved'?'Изменение утверждено и вступит в силу с указанной даты.':'Изменение структуры применено.':'Изменение структуры отправлено директору на утверждение.')
        :structured?(translationChanged?'Таджикское название сохранено.':'Изменений нет.'):'Элемент справочника сохранён.');
    }catch(cause){
      const message=cause instanceof Error?cause.message:'Не удалось сохранить элемент.';
      setError(requestCreated?`Проект изменения создан, но не применён. Проверьте его в разделе «Структура компании» или повторите сохранение: ${message}`
        :translationSaved?`Таджикское название сохранено, но проект изменения структуры не создан: ${message}`:message);
    }finally{setBusy(false);}
  }
  async function savePositionGroup(input:{nameRu:string;nameTg:string|null;changeTg:boolean;effectiveDate:string;basis:string}){
    if(!positionGroup)return;
    const active=positionGroup.entries.filter((entry)=>entry.isActive);
    const renaming=input.nameRu!==positionGroup.nameRu;
    if(renaming&&active.some((entry)=>!entry.sourceNodeId)){setError('Не найдена ветка структуры для одной из должностей.');return;}
    setBusy(true);setError(null);setNotice(null);
    let translations=0;let requests=0;let decisions=0;
    try{
      if(input.changeTg)for(const entry of active){
        if(entry.nameTg===input.nameTg)continue;
        await upsertHrReference({category:'position',code:entry.code,nameRu:entry.nameRu,nameTg:input.nameTg},session.csrfToken);
        translations++;
      }
      if(renaming)for(const entry of active){
        const request=await createOrganizationChangeRequest({nodeId:entry.sourceNodeId!,action:'rename',newName:input.nameRu,
          effectiveDate:input.effectiveDate,basis:input.basis,idempotencyKey:`${groupRenameKey}-${entry.id}`},session.csrfToken);
        requests++;
        if(direct){const decided=await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken);
          if(decided.status==='conflicted')throw new Error(`Ветка «${entry.parentName??entry.nameRu}» изменилась. Проверьте проект в разделе «Структура компании».`);
          decisions++;}
      }
      setPositionGroup(null);await refresh();
      setNotice(renaming?(direct?`Название сохранено для ${decisions} веток. Оно вступит в силу с указанной даты.`:`Проектов переименования отправлено директору: ${requests}.`)
        :`Таджикский перевод сохранён для ${translations} веток.`);
    }catch(cause){
      const message=cause instanceof Error?cause.message:'Не удалось изменить должность.';
      setPositionGroup(null);await refresh().catch(()=>undefined);
      setError(`Изменено переводов: ${translations}; создано проектов: ${requests}; применено решений: ${decisions}. Остальные ветки не изменены. ${message}`);
    }finally{setBusy(false);}
  }
  async function archivePositionGroup(input:{effectiveDate:string;basis:string}){
    if(!archiveGroup)return;
    const active=archiveGroup.entries.filter((entry)=>entry.isActive);
    if(active.some((entry)=>!entry.sourceNodeId)){setError('Не найдена ветка структуры для одной из должностей.');return;}
    setBusy(true);setError(null);setNotice(null);
    let requests=0;let decisions=0;
    try{
      const positionIds=new Set(active.map((entry)=>entry.sourceNodeId!));
      const [staffing,changes]=await Promise.all([getStaffing(),getStaffingChangeRequests()]);
      const slots=staffing.items.filter((slot)=>positionIds.has(slot.positionId)&&slot.status==='active'&&
        (slot.effectiveTo===null||slot.effectiveTo>=input.effectiveDate));
      if(slots.length)throw new Error(`Сначала закройте штатные единицы: ${slots.map((slot)=>slot.code).join(', ')}.`);
      const pending=changes.items.filter((request)=>positionIds.has(request.positionId)&&['pending_approval','approved'].includes(request.status));
      if(pending.length)throw new Error('Сначала завершите проекты изменения штатного расписания по этим должностям.');
      for(const entry of active){
        const request=await createOrganizationChangeRequest({nodeId:entry.sourceNodeId!,action:'archive',effectiveDate:input.effectiveDate,
          basis:input.basis,idempotencyKey:`${groupArchiveKey}-${entry.id}`},session.csrfToken);
        requests++;
        if(direct){const decided=await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken);
          if(decided.status==='conflicted')throw new Error(`Ветка «${entry.parentName??entry.nameRu}» изменилась. Проверьте проект в разделе «Структура компании».`);
          decisions++;}
      }
      setArchiveGroup(null);await refresh();
      setNotice(direct?`Архивирование утверждено для ${decisions} веток. Оно вступит в силу с указанной даты.`
        :`Проектов архивирования отправлено директору: ${requests}.`);
    }catch(cause){
      const message=cause instanceof Error?cause.message:'Не удалось удалить должность.';
      if(requests){setArchiveGroup(null);await refresh();setError(`Создано проектов: ${requests}; применено решений: ${decisions}. Проверьте оставшиеся ветки. ${message}`);}
      else setError(message);
    }finally{setBusy(false);}
  }
  async function saveStructureRequest(input:CreateOrganizationChangeRequest){
    setBusy(true);setError(null);setNotice(null);
    try{const request=await createOrganizationChangeRequest(input,session.csrfToken);
      const decided=direct?await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken):null;
      setDialogOpen(false);setArchiveTarget(null);setMovingNode(null);
      await refresh();setNotice(direct?(decided?.status==='conflicted'?'Изменение не применено: версия структуры изменилась. Проверьте проект в разделе «Структура компании».':decided?.status==='approved'?'Изменение утверждено и вступит в силу с указанной даты.':'Изменение структуры применено.'):'Проект отправлен генеральному директору. После утверждения справочники и связанные разделы обновятся.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось отправить проект изменения.');}
    finally{setBusy(false);}
  }
  async function openCreate(){
    setError(null);setEditing(null);
    if(isStructureCategory(category)){
      try{const tree=await getOrganizationTree();const availableUnits=category==='position'?positionParents(tree.roots):structureUnits(tree.roots);
        if(!availableUnits.length){setError('В действующей структуре нет подразделений для добавления элемента.');return;}
        setUnits(availableUnits);}
      catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить подразделения.');return;}
    }
    setDialogOpen(true);
  }
  function openMove(node:OrganizationNode,targetId=''){
    if(!hierarchy)return;
    if(targetId&&!canMoveOrganizationNode(hierarchy.roots,node.id,targetId)){setError('Нельзя переместить элемент структуры в выбранную ветку.');return;}
    setError(null);setNotice(null);setMovingNode(node);setMoveParentId(targetId);
  }
  async function removeEntry(entry:HrReferenceEntry){
    if(isStructureCategory(entry.category)){setError(null);setArchiveTarget(entry);return;}
    if(!entry.isActive){setBusy(true);setError(null);try{await upsertHrReference({category:entry.category,code:entry.code,nameRu:entry.nameRu,nameTg:entry.nameTg,nameEn:entry.nameEn,sortOrder:entry.sortOrder},session.csrfToken);await refresh();setNotice('Элемент восстановлен.');}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось восстановить элемент.');}finally{setBusy(false);}return;}
    if(!window.confirm(`Архивировать «${entry.nameRu}»? История и связанные данные сохранятся.`))return;
    setBusy(true);setError(null);
    try{await archiveHrReference(entry.id,session.csrfToken);await refresh();setNotice('Элемент перенесён в архив.');}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось архивировать элемент.');}
    finally{setBusy(false);}
  }
  async function saveProfile(input:Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>){setProfileBusy(true);setError(null);try{const next=await updateHrOrganizationProfile(input,session.csrfToken);setProfile(next);window.dispatchEvent(new Event(BRAND_CHANGED));setNotice('Профиль организации сохранён.');}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось сохранить профиль организации.');}finally{setProfileBusy(false);}}
  async function openEdit(entry:HrReferenceEntry){setError(null);setEditParentId(null);
    if(entry.category==='position'){
      try{const [tree,staffing,changes]=await Promise.all([getOrganizationTree(),getStaffing(),getStaffingChangeRequests()]);const currentParent=parentOf(tree.roots,entry.sourceNodeId??'');
        if(currentParent===undefined){setError('Не удалось найти должность в действующей структуре компании. Обновите страницу.');return;}
        if(currentParent===null&&entry.sourceNodeId!=='ceo'){setError('Не удалось определить подчинение должности. Обновите структуру компании.');return;}
        const availableUnits=positionParents(tree.roots).filter((unit)=>!entry.sourceNodeId||canMoveOrganizationNode(tree.roots,entry.sourceNodeId,unit.id)||unit.id===currentParent);
        if(currentParent&&!availableUnits.some((unit)=>unit.id===currentParent)){
          const parentNode=nodeById(tree.roots,currentParent);
          if(!parentNode||parentNode.effectiveStatus!=='active'){setError('Не удалось определить действующее подразделение должности. Обновите структуру компании.');return;}
          availableUnits.unshift({id:parentNode.id,name:`${parentNode.name} · текущее подчинение`});
        }
        setUnits(availableUnits);setEditParentId(currentParent);setStaffingSlots(staffing.items);setStaffingRequests(changes.items);
      }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить должность и штатные единицы.');return;}
    }
    setEditing(entry);setRenameKey(`dict-${crypto.randomUUID()}`);setDialogOpen(true);
  }
  function entryActions(entry:HrReferenceEntry){return <div className="dictionary-actions"><button className="icon-button" type="button" aria-label={`Изменить ${category==='position'?'должность':'названия'}: ${entry.nameRu}${entry.parentName?` — ${entry.parentName}`:''}`} title={entry.isActive?'Изменить':'Сначала восстановите элемент'} disabled={!entry.isActive} onClick={()=>void openEdit(entry)}><FontAwesomeIcon icon={faPen} aria-hidden="true"/></button>
    <button className="icon-button dictionary-delete" type="button" aria-label={`${entry.isActive?'Архивировать':'Восстановить'} ${entry.nameRu}${entry.parentName?` — ${entry.parentName}`:''}`} title={!entry.isActive&&!entry.canRestore?'Сначала восстановите вышестоящее подразделение':entry.isActive?'Архивировать':'Восстановить'} onClick={()=>void removeEntry(entry)} disabled={busy||Boolean(isStructureCategory(category)&&entry.sourceNodeId==='ceo')||(!entry.isActive&&!entry.canRestore)}><FontAwesomeIcon icon={entry.isActive?faTrash:faRotateLeft} aria-hidden="true"/></button></div>;}
  return <><div className="content-heading dictionary-heading"><div><div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div><h1>Справочники HR</h1><p>Единые названия, переводы и профиль организации для кадрового учёта.</p></div><button className="secondary-button" type="button" onClick={()=>void refresh()} disabled={loading}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    {section==='catalog'&&<div className="approval-summary dictionary-summary"><FontAwesomeIcon icon={faBook} aria-hidden="true" /><span>{isStructureCategory(category)?(direct?'Изменения администратора применяются без решения директора с указанной даты.':'Названия, добавление, перенос и архивирование доступны здесь. Изменения структуры применяются после решения генерального директора.'):'Эти значения используются в карточках сотрудников. Архивирование убирает вариант из новых записей и сохраняет историю.'}</span></div>}
    {error&&<div className="form-error approval-feedback" role="alert">{error}</div>}{notice&&<div className="approval-success approval-feedback" role="status">{notice}</div>}
    <nav className="admin-module-tabs" aria-label="Разделы справочников"><a className={`admin-module-tab ${section==='catalog'?'is-active':''}`} href="#catalog" aria-current={section==='catalog'?'page':undefined}><FontAwesomeIcon icon={faBook} aria-hidden="true" /> Кадровые справочники</a><a className={`admin-module-tab ${section==='organization'?'is-active':''}`} href="#organization-profile" aria-current={section==='organization'?'page':undefined}><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /> Организация</a></nav>
    <section id="catalog" className={`employee-info-panel dictionary-panel ${section==='catalog'?'':'dictionary-panel-hidden'}`}>
      <div className="dictionary-toolbar"><label className="dictionary-select-label">РАЗДЕЛ<select value={category} onChange={(event)=>{setCategory(event.target.value as HrReferenceCategory);setExpandedGroup(null);}}>{categories.map((value)=><option key={value} value={value}>{categoryLabels[value]}</option>)}</select></label>
        <div className="dictionary-toolbar-actions"><button className="secondary-button" type="button" aria-pressed={showArchived} onClick={()=>{setShowArchived((value)=>!value);setPage(1);}}>{showArchived?'Скрыть архив':'Показать архив'}</button>{isStructureCategory(category)&&<Link className="secondary-button" href="/structure"><FontAwesomeIcon icon={faBuilding} aria-hidden="true"/> Полная структура</Link>}
          <button className="primary-button" type="button" onClick={()=>void openCreate()}><FontAwesomeIcon icon={faPlus} aria-hidden="true"/> Добавить</button></div></div>
      {loading?<p className="detail-muted">Загружаем справочник…</p>:category==='department'&&hierarchy?<DepartmentHierarchy tree={hierarchy} entries={[...items,...leadershipEntries]} includeArchived={showArchived} busy={busy} onEdit={(entry)=>void openEdit(entry)} onArchive={(entry)=>void removeEntry(entry)} onMove={openMove}/>:<div className="dictionary-table-wrap"><table className="dictionary-table"><thead><tr><th>#</th><th>Название (рус.)</th><th>Название (тадж.)</th><th>{category==='department'?'Должностей':category==='position'?'Штатных единиц':category==='driver_license_category'?'':'Используется'}</th><th>Действия</th></tr></thead>
        {visible.map((row,index)=><tbody key={row.id} id={`dictionary-group-${(page-1)*pageSize+index}`}><tr><td>{(page-1)*pageSize+index+1}</td><td><strong>{row.nameRu}</strong>{row.entries.length>1&&<small>Веток структуры: {row.entries.length}</small>}{row.entries.every((entry)=>!entry.isActive)&&<small>В архиве</small>}</td><td>{row.translationConflict?'Проверить переводы':row.nameTg||'—'}</td><td>{category==='driver_license_category'?'—':<span className="dictionary-count">{row.usageCount}</span>}</td>
          <td>{row.entries.length>1?<div className="dictionary-group-actions"><button className="icon-button" type="button" aria-label={`Изменить название должности во всех ветках: ${row.nameRu}`} title="Изменить название во всех ветках" disabled={busy||row.entries.every((entry)=>!entry.isActive)} onClick={()=>{setError(null);setPositionGroup(row);setGroupRenameKey(`dict-group-${crypto.randomUUID()}`);}}><FontAwesomeIcon icon={faPen} aria-hidden="true"/></button><button className="icon-button dictionary-delete" type="button" aria-label={`Удалить должность из всех веток: ${row.nameRu}`} title="Удалить из действующих списков во всех ветках" disabled={busy||row.entries.every((entry)=>!entry.isActive)} onClick={()=>{setError(null);setArchiveGroup(row);setGroupArchiveKey(`dict-archive-${crypto.randomUUID()}`);}}><FontAwesomeIcon icon={faTrash} aria-hidden="true"/></button><button className="secondary-button dictionary-group-toggle" type="button" aria-expanded={expandedGroup===row.id} aria-controls={`dictionary-group-${(page-1)*pageSize+index}`} onClick={()=>setExpandedGroup((value)=>value===row.id?null:row.id)}>{expandedGroup===row.id?'Свернуть':'Показать'} ветки ({row.entries.length})</button></div>:entryActions(row.entries[0]!)}</td></tr>
          {expandedGroup===row.id&&row.entries.length>1&&row.entries.map((entry)=><tr key={entry.id} className="dictionary-branch-row"><td aria-hidden="true" /><td><span className="dictionary-branch-name">{entry.parentName??'Без подразделения'}</span>{!entry.isActive&&<small>{entry.canRestore?'В архиве':'Архивирована вышестоящая ветка'}</small>}</td><td>{entry.nameTg||'—'}</td><td><span className="dictionary-count">{entry.usageCount}</span></td><td>{entryActions(entry)}</td></tr>)}</tbody>)}</table></div>}
      {category!=='department'&&pages>1&&<div className="dictionary-pagination"><button className="secondary-button" type="button" disabled={page===1} onClick={()=>setPage((value)=>value-1)}>Назад</button><span>Страница {page} из {pages}</span><button className="secondary-button" type="button" disabled={page===pages} onClick={()=>setPage((value)=>value+1)}>Далее</button></div>}
    </section>
    {profile&&<section id="organization-profile" className={`employee-info-panel dictionary-panel dictionary-organization-panel ${section==='organization'?'':'dictionary-panel-hidden'}`}><div className="dictionary-section-heading"><div><div className="section-eyebrow">ПРОФИЛЬ ОРГАНИЗАЦИИ</div><h2>Данные организации</h2><p className="detail-muted">Названия, адрес, контакты и логотип для кадровой системы.</p></div><FontAwesomeIcon icon={faGlobe} aria-hidden="true" /></div><div className="dictionary-organization-layout"><OrganizationLogoUpload profile={profile} csrfToken={session.csrfToken} onUploaded={(next)=>{setProfile(next);setNotice('Логотип загружен.');}} /><ProfileForm profile={profile} busy={profileBusy} onSubmit={(input)=>void saveProfile(input)} /></div></section>}
    <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>{editing?(editing.category==='position'?'Изменить должность':'Изменить названия'):'Добавить элемент'}</Dialog.Title><Dialog.Description>Раздел: {categoryLabels[editing?.category??category]}</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}
      {isStructureCategory(category)&&!editing?<StructureCreateForm category={category} units={units} busy={busy} direct={direct} onSubmit={(input)=>void saveStructureRequest(input)} onCancel={()=>setDialogOpen(false)}/>:<EntryForm key={`${editing?.category??category}-${editing?.id??'new'}`} entry={editing} category={editing?.category??category} busy={busy} direct={direct} units={units} parentId={editParentId} staffingSlots={staffingSlots} staffingRequests={staffingRequests} onSubmit={(input,basis,newParentId,targetCount,effectiveDate,orderNumber,orderDate)=>void saveEntry(input,basis,newParentId,targetCount,effectiveDate,orderNumber,orderDate)} onCancel={()=>setDialogOpen(false)}/>}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Dialog.Root open={positionGroup!==null} onOpenChange={(next)=>{if(!next&&!busy)setPositionGroup(null);}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>Изменить название должности во всех ветках</Dialog.Title><Dialog.Description>Раздел: Должности</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" disabled={busy}><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}{positionGroup&&<PositionGroupRenameForm key={positionGroup.id} row={positionGroup} busy={busy} direct={direct} onSubmit={(input)=>void savePositionGroup(input)} onCancel={()=>setPositionGroup(null)}/>}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Dialog.Root open={archiveGroup!==null} onOpenChange={(next)=>{if(!next&&!busy)setArchiveGroup(null);}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>Удалить должность из всех веток</Dialog.Title><Dialog.Description>Раздел: Должности</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" disabled={busy}><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}{archiveGroup&&<PositionGroupArchiveForm key={archiveGroup.id} row={archiveGroup} busy={busy} direct={direct} onSubmit={(input)=>void archivePositionGroup(input)} onCancel={()=>setArchiveGroup(null)}/>}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Dialog.Root open={archiveTarget!==null} onOpenChange={(next)=>{if(!next)setArchiveTarget(null);}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>{archiveTarget?.isActive?'Архивировать элемент':'Восстановить элемент'}</Dialog.Title><Dialog.Description>Раздел: {categoryLabels[archiveTarget?.category??category]}</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}{archiveTarget&&<StructureArchiveForm entry={archiveTarget} hasChildren={Boolean(nodeById(hierarchy?.roots??[],archiveTarget.sourceNodeId??'')?.children.length)} busy={busy} direct={direct} onSubmit={(input)=>void saveStructureRequest(input)} onCancel={()=>setArchiveTarget(null)}/>}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Dialog.Root open={movingNode!==null} onOpenChange={(next)=>{if(!next)setMovingNode(null);}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>Переместить {movingNode?.kind==='position'?'должность':'подразделение'}</Dialog.Title><Dialog.Description>Изменение подчинения в структуре компании</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}{movingNode&&hierarchy&&<DepartmentMoveForm key={`${movingNode.id}-${moveParentId}`} node={movingNode} tree={hierarchy} initialParentId={moveParentId} busy={busy} direct={direct} onSubmit={(input)=>void saveStructureRequest(input)} onCancel={()=>setMovingNode(null)}/>}</Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}
export function HrDictionariesWorkspace(){return <EmployeeShell section="dictionaries">{(session)=><HrDictionariesContent session={session}/>}</EmployeeShell>;}
