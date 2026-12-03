'use client';

import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBook, faBuilding, faFloppyDisk, faGlobe, faPen, faPlus, faRotateRight, faTrash, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, HrOrganizationProfile, HrReferenceCategory, HrReferenceEntry, HrReferenceUpsert } from '@ttl-hr/contracts';
import { createOrganizationChangeRequest } from '@/lib/api';
import { getHrOrganizationProfile, getHrReferenceCatalog, archiveHrReference, updateHrOrganizationProfile, upsertHrReference } from '@/lib/hr-references';
import { EmployeeShell } from './employee-shell';
import { BRAND_CHANGED } from './organization-brand';
import { OrganizationLogoUpload } from './organization-logo-upload';
import Link from 'next/link';

const categoryLabels:Record<HrReferenceCategory,string>={department:'Отделы и департаменты',position:'Должности',city:'Города',office:'Офисы',marital_status:'Семейное положение',driver_license_category:'Категории водительских прав'};
const categories:HrReferenceCategory[]=['department','position','city','office','marital_status','driver_license_category'];
const isStructureCategory=(category:HrReferenceCategory)=>category==='department'||category==='position';
const alphabetical=new Intl.Collator('ru',{sensitivity:'base',numeric:true});
const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());

function EntryForm({entry,category,busy,onSubmit,onCancel}:{entry:HrReferenceEntry|null;category:HrReferenceCategory;busy:boolean;onSubmit:(value:HrReferenceUpsert,basis:string)=>void;onCancel:()=>void}){
  const structured=isStructureCategory(category);
  const [nameRu,setNameRu]=useState(entry?.nameRu??'');
  const renaming=structured&&Boolean(entry)&&nameRu.trim()!==entry?.nameRu;
  return <form className="dictionary-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);onSubmit({category,code:structured?entry?.code??'':String(data.get('code')??'').trim(),nameRu:String(data.get('nameRu')??'').trim(),nameTg:String(data.get('nameTg')??'').trim()||null,...(structured?{}:{nameEn:String(data.get('nameEn')??'').trim()||null,sortOrder:Number(data.get('sortOrder')??0)})},String(data.get('basis')??'').trim());}}>
    {!structured&&<div className="dictionary-form-grid"><label>Код<input name="code" defaultValue={entry?.code??''} required maxLength={120} /></label><label>Порядок<input name="sortOrder" type="number" min="0" defaultValue={entry?.sortOrder??0} /></label></div>}
    <label>Название (русский)<input name="nameRu" value={structured?nameRu:undefined} defaultValue={structured?undefined:entry?.nameRu??''} onChange={structured?(event)=>setNameRu(event.target.value):undefined} required minLength={structured?2:1} maxLength={structured?200:240} /></label>
    <label>Название (таджикский)<input name="nameTg" defaultValue={entry?.nameTg??''} maxLength={240} /></label>
    {!structured&&<label>Название (English)<input name="nameEn" defaultValue={entry?.nameEn??''} maxLength={240} /></label>}
    {renaming&&<label>Основание переименования<textarea name="basis" required minLength={3} maxLength={2000} rows={3} placeholder="Укажите основание для решения директора" /></label>}
    {structured&&<p className="detail-muted">Таджикское название сохраняется сразу. Изменение русского названия вступит в силу после утверждения генеральным директором.</p>}
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button><button className="primary-button" type="submit" disabled={busy}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true" />{busy?'Сохраняем…':renaming?'Сохранить и отправить директору':'Сохранить'}</button></div>
  </form>;
}

function ProfileForm({profile,busy,onSubmit}:{profile:HrOrganizationProfile;busy:boolean;onSubmit:(value:Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>)=>void}){
  const fields:[keyof HrOrganizationProfile,string,string][]=[['legalNameRu','Полное название (русский)','full'],['legalNameTg','Полное название (таджикский)','full'],['legalNameEn','Полное название (English)','full'],['shortName','Короткое название','full'],['legalForm','Организационно-правовая форма','half'],['taxId','ИНН','half'],['registrationNo','Регистрационный номер','half'],['addressRu','Адрес (русский)','full'],['addressTg','Адрес (таджикский)','full'],['addressEn','Адрес (English)','full'],['phone','Телефон','half'],['email','Email','half'],['website','Сайт','half'],['logoAlt','Описание логотипа','full']];
  return <form className="dictionary-profile-form" onSubmit={(event)=>{event.preventDefault();const data=new FormData(event.currentTarget);const input:Record<string,string|null>={logoUrl:profile.logoUrl};for(const [key] of fields)input[key]=String(data.get(key)??'').trim()||null;onSubmit(input as Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>);}}><div className="dictionary-profile-grid">{fields.map(([key,label,span])=><label key={key} className={span==='full'?'is-full':''}>{label}<input name={key} defaultValue={profile[key]??''} maxLength={1000} /></label>)}</div><div className="staffing-dialog-actions"><button className="primary-button" type="submit" disabled={busy}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true" />{busy?'Сохраняем…':'Сохранить профиль'}</button></div></form>;
}

export function HrDictionariesContent({session}:{session:AuthSession}){
  const [section,setSection]=useState('catalog');
  useEffect(()=>{
    const sync=()=>setSection(window.location.hash==='#organization-profile'?'organization':'catalog');
    sync();window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);
  },[]);
  const [category,setCategory]=useState<HrReferenceCategory>('department'); const [items,setItems]=useState<HrReferenceEntry[]>([]); const [profile,setProfile]=useState<HrOrganizationProfile|null>(null); const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [error,setError]=useState<string|null>(null); const [notice,setNotice]=useState<string|null>(null); const [editing,setEditing]=useState<HrReferenceEntry|null>(null); const [renameKey,setRenameKey]=useState(''); const [dialogOpen,setDialogOpen]=useState(false); const [profileBusy,setProfileBusy]=useState(false); const [page,setPage]=useState(1); const pageSize=18;
  async function refresh(nextCategory=category){setLoading(true);setError(null);try{const [catalog,org]=await Promise.all([getHrReferenceCatalog(nextCategory),profile?Promise.resolve(profile):getHrOrganizationProfile()]);setItems(catalog.items);setProfile(org);setPage(1);}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить справочники.');}finally{setLoading(false);}}
  // Initial synchronization loads the protected catalog and organization profile.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(()=>{void refresh();},[category]);
  const sorted=useMemo(()=>[...items].sort((a,b)=>alphabetical.compare(a.nameRu,b.nameRu)||a.id.localeCompare(b.id)),[items]);
  const pages=Math.max(1,Math.ceil(sorted.length/pageSize)); const visible=useMemo(()=>sorted.slice((page-1)*pageSize,page*pageSize),[sorted,page]);
  async function saveEntry(input:HrReferenceUpsert,basis:string){
    setBusy(true);setError(null);setNotice(null);
    const structured=isStructureCategory(category);
    const renaming=structured&&Boolean(editing)&&input.nameRu!==editing?.nameRu;
    const translationChanged=structured&&Boolean(editing)&&input.nameTg!==editing?.nameTg;
    let translationSaved=false;
    try{
      if(!structured||translationChanged){
        await upsertHrReference(renaming?{...input,nameRu:editing!.nameRu}:input,session.csrfToken);
        translationSaved=Boolean(translationChanged);
      }
      if(renaming){
        if(!editing?.sourceNodeId)throw new Error('Не найдена ветка структуры для переименования.');
        await createOrganizationChangeRequest({nodeId:editing.sourceNodeId,action:'rename',newName:input.nameRu,
          effectiveDate:localDate(),basis,idempotencyKey:renameKey},session.csrfToken);
      }
      setDialogOpen(false);setEditing(null);await refresh();
      setNotice(renaming?'Русское название отправлено директору на утверждение.'
        :structured?'Таджикское название сохранено.':'Элемент справочника сохранён.');
    }catch(cause){
      const message=cause instanceof Error?cause.message:'Не удалось сохранить элемент.';
      setError(translationSaved?`Таджикское название сохранено, но русское переименование не отправлено: ${message}`:message);
    }finally{setBusy(false);}
  }
  async function removeEntry(entry:HrReferenceEntry){if(!window.confirm(`Архивировать «${entry.nameRu}»? История и связанные данные сохранятся.`))return;setBusy(true);setError(null);try{await archiveHrReference(entry.id,session.csrfToken);await refresh();setNotice('Элемент перенесён в архив.');}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось архивировать элемент.');}finally{setBusy(false);}}
  async function saveProfile(input:Partial<Omit<HrOrganizationProfile,'id'|'updatedAt'>>){setProfileBusy(true);setError(null);try{const next=await updateHrOrganizationProfile(input,session.csrfToken);setProfile(next);window.dispatchEvent(new Event(BRAND_CHANGED));setNotice('Профиль организации сохранён.');}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось сохранить профиль организации.');}finally{setProfileBusy(false);}}
  return <><div className="content-heading dictionary-heading"><div><div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div><h1>Справочники HR</h1><p>Единые названия, переводы и профиль организации для кадрового учёта.</p></div><button className="secondary-button" type="button" onClick={()=>void refresh()} disabled={loading}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    <div className="approval-summary dictionary-summary"><FontAwesomeIcon icon={faBook} aria-hidden="true" /><span>{isStructureCategory(category)?'Русское и таджикское названия редактируются здесь. Русское переименование применяется после утверждения генеральным директором.':'Изменения доступны администраторам и руководителю HR. Удаление выполняется архивированием, чтобы не разрушить историю сотрудников и штатного расписания.'}</span></div>
    {error&&<div className="form-error approval-feedback" role="alert">{error}</div>}{notice&&<div className="approval-success approval-feedback" role="status">{notice}</div>}
    <nav className="admin-module-tabs" aria-label="Разделы справочников"><a className={`admin-module-tab ${section==='catalog'?'is-active':''}`} href="#catalog" aria-current={section==='catalog'?'page':undefined}><FontAwesomeIcon icon={faBook} aria-hidden="true" /> Кадровые справочники</a><a className={`admin-module-tab ${section==='organization'?'is-active':''}`} href="#organization-profile" aria-current={section==='organization'?'page':undefined}><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /> Организация</a></nav>
    <section id="catalog" style={{display:section==='catalog'?undefined:'none'}} className="employee-info-panel dictionary-panel"><div className="dictionary-toolbar"><label className="dictionary-select-label">РАЗДЕЛ<select value={category} onChange={(event)=>setCategory(event.target.value as HrReferenceCategory)}>{categories.map((value)=><option key={value} value={value}>{categoryLabels[value]}</option>)}</select></label>{isStructureCategory(category)?<Link className="secondary-button" href="/structure"><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /> Изменить структуру</Link>:<button className="primary-button" type="button" onClick={()=>{setError(null);setEditing(null);setDialogOpen(true);}}><FontAwesomeIcon icon={faPlus} aria-hidden="true" /> Добавить</button>}</div>{loading?<p className="detail-muted">Загружаем справочник…</p>:<div className="dictionary-table-wrap"><table className="dictionary-table"><thead><tr><th>#</th><th>Название (рус.)</th><th>Название (тадж.)</th><th>{category==='department'?'Должностей':category==='position'?'Штатных единиц':'Используется'}</th><th>Действия</th></tr></thead><tbody>{visible.map((entry,index)=><tr key={entry.id}><td>{(page-1)*pageSize+index+1}</td><td><strong>{entry.nameRu}</strong>{!isStructureCategory(category)&&<small>{entry.code}</small>}{isStructureCategory(category)&&!entry.isActive&&<small>Архивная ветка</small>}</td><td>{entry.nameTg||'—'}</td><td><span className="dictionary-count">{entry.usageCount}</span></td><td><div className="dictionary-actions"><button className="icon-button" type="button" aria-label={`Изменить названия: ${entry.nameRu}`} title="Изменить названия" onClick={()=>{setError(null);setEditing(entry);setRenameKey(`dict-${crypto.randomUUID()}`);setDialogOpen(true);}}><FontAwesomeIcon icon={faPen} aria-hidden="true" /></button>{!isStructureCategory(category)&&<button className="icon-button dictionary-delete" type="button" aria-label={`Архивировать ${entry.nameRu}`} title="Архивировать" onClick={()=>void removeEntry(entry)} disabled={busy}><FontAwesomeIcon icon={faTrash} aria-hidden="true" /></button>}</div></td></tr>)}</tbody></table></div>}{pages>1&&<div className="dictionary-pagination"><button className="secondary-button" type="button" disabled={page===1} onClick={()=>setPage((value)=>value-1)}>Назад</button><span>Страница {page} из {pages}</span><button className="secondary-button" type="button" disabled={page===pages} onClick={()=>setPage((value)=>value+1)}>Далее</button></div>}</section>
    {profile&&<section style={{display:section==='organization'?undefined:'none'}} id="organization-profile" className="employee-info-panel dictionary-panel dictionary-organization-panel"><div className="dictionary-section-heading"><div><div className="section-eyebrow">ПРОФИЛЬ ОРГАНИЗАЦИИ</div><h2>Название, реквизиты и логотип</h2><p className="detail-muted">Укажите название организации и загрузите логотип для интерфейса системы.</p></div><FontAwesomeIcon icon={faGlobe} aria-hidden="true" /></div><OrganizationLogoUpload profile={profile} csrfToken={session.csrfToken} onUploaded={(next)=>{setProfile(next);setNotice('Логотип загружен.');}} /><ProfileForm profile={profile} busy={profileBusy} onSubmit={(input)=>void saveProfile(input)} /></section>}
    <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="staffing-dialog dictionary-dialog"><div className="staffing-dialog-heading"><div><Dialog.Title>{editing?'Изменить названия':'Добавить элемент'}</Dialog.Title><Dialog.Description>Раздел: {categoryLabels[category]}</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>{error&&<div className="form-error" role="alert">{error}</div>}<EntryForm key={`${category}-${editing?.id??'new'}`} entry={editing} category={category} busy={busy} onSubmit={(input,basis)=>void saveEntry(input,basis)} onCancel={()=>setDialogOpen(false)} /></Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}
export function HrDictionariesWorkspace(){return <EmployeeShell section="dictionaries">{(session)=><HrDictionariesContent session={session}/>}</EmployeeShell>;}
