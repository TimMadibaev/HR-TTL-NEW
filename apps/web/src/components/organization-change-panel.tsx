'use client';

import { useEffect,useState,type FormEvent } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArchive,faArrowsUpDown,faCircleCheck,faClockRotateLeft,faPen,faPlus,faRotateLeft,faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,OrganizationChangeRequest,OrganizationNode } from '@ttl-hr/contracts';
import { ApiError,createOrganizationChangeRequest,decideOrganizationChangeRequest } from '@/lib/api';
import { ReauthBox } from './reauth-box';
import { getAdminApprovalPolicy } from '@/lib/admin-approval-policy';

const actionLabel={create:'Добавление',archive:'Удаление из структуры',restore:'Восстановление',rename:'Переименование',move:'Перемещение'} as const;
const statusLabel={pending_approval:'Ожидает решения',approved:'Запланировано',applied:'Применено',
  rejected:'Отклонено',conflicted:'Конфликт'} as const;

function localDate():string{return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());}
function units(nodes:OrganizationNode[],result:{id:string;name:string}[]=[]):{id:string;name:string}[]{for(const item of nodes){if(item.kind==='unit')result.push({id:item.id,name:item.name});units(item.children,result);}return result;}
function contains(node:OrganizationNode,id:string):boolean{return node.id===id||node.children.some((child)=>contains(child,id));}

export function OrganizationDecisionForm({request,session,onChanged}:{request:OrganizationChangeRequest;session:AuthSession;
  onChanged:()=>Promise<void>}){
  const [decision,setDecision]=useState<'approve'|'reject'>('approve');
  const [orderNumber,setOrderNumber]=useState('');const [orderDate,setOrderDate]=useState(localDate());
  const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError(null);
    try{
      await decideOrganizationChangeRequest(request.id,{decision,reason:reason||undefined,
        orderNumber:decision==='approve'&&session.user.role==='general_director'?orderNumber:undefined,
        orderDate:decision==='approve'&&session.user.role==='general_director'?orderDate:undefined},session.csrfToken);
      await onChanged();
    }catch(cause){setError(cause instanceof ApiError?cause.message:'Не удалось записать решение.');}
    finally{setBusy(false);}
  }
  return <form className="approval-decision-form organization-decision-form" onSubmit={submit}>
    {error&&<p className="field-error" role="alert">{error}</p>}
    <fieldset><legend>Решение</legend><label><input type="radio" checked={decision==='approve'}
      onChange={()=>setDecision('approve')}/> Утвердить</label><label><input type="radio" checked={decision==='reject'}
      onChange={()=>setDecision('reject')}/> Отклонить</label></fieldset>
    {decision==='approve'&&session.user.role==='general_director'?<div className="approval-order-fields"><label>Номер приказа<input required maxLength={100}
      value={orderNumber} onChange={(event)=>setOrderNumber(event.target.value)}/></label><label>Дата приказа<input required
      type="date" value={orderDate} onChange={(event)=>setOrderDate(event.target.value)}/></label></div>:decision==='reject'?
      <label>Причина отклонения<textarea required minLength={3} maxLength={1000} rows={2} value={reason}
        onChange={(event)=>setReason(event.target.value)}/></label>:null}
    <button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':'Записать решение'}</button>
  </form>;
}

export function OrganizationChangePanel({session,node,roots,requests,onChanged}:{session:AuthSession;node:OrganizationNode|null;roots:OrganizationNode[];
  requests:OrganizationChangeRequest[];onChanged:()=>Promise<void>}){
  const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  const [verifiedUntil,setVerifiedUntil]=useState<string|null>(null);
  const [direct,setDirect]=useState(false);
  useEffect(()=>{if(session.user.role==='platform_admin')void getAdminApprovalPolicy().then(setDirect).catch(()=>setDirect(false));},[session.user.role]);
  const [editOpen,setEditOpen]=useState(false);const [addOpen,setAddOpen]=useState(false);const [editAction,setEditAction]=useState<'rename'|'move'>('rename');
  const canPrepare=['platform_admin','hr_admin','hr_specialist'].includes(session.user.role);
  const pending=requests.filter((item)=>item.status==='pending_approval');
  const verified=verifiedUntil!==null&&new Date(verifiedUntil)>new Date();
  const action=node?.status==='archived'?'restore':'archive';
  const hasPending=node?pending.some((item)=>item.nodeId===node.id):false;
  const canChangeNode=Boolean(node&&(node.status==='archived'||node.effectiveStatus==='active'));

  async function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!node)return;const data=new FormData(event.currentTarget);setBusy(true);setError(null);
    try{
      const requestAction=addOpen?'create':editOpen?editAction:action;
      const request=await createOrganizationChangeRequest({nodeId:node.id,action:requestAction,effectiveDate:String(data.get('effectiveDate')),
        newName:requestAction==='rename'||requestAction==='create'?String(data.get('newName')??''):undefined,newParentId:requestAction==='move'?String(data.get('newParentId')??''):undefined,
        newKind:requestAction==='create'?String(data.get('newKind')??'') as 'unit'|'position':undefined,
        basis:String(data.get('basis')),idempotencyKey:`org-${crypto.randomUUID()}`},session.csrfToken);
      if(direct)await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken);
      setOpen(false);setEditOpen(false);setAddOpen(false);await onChanged();
    }catch(cause){setError(cause instanceof ApiError?cause.message:'Не удалось подготовить проект.');}
    finally{setBusy(false);}
  }

  if(!canPrepare&&session.user.role!=='general_director'&&requests.length===0)return null;
  return <section className="employee-info-panel organization-change-panel" aria-labelledby="organization-change-heading">
    <div className="access-action-heading"><div><div className="section-eyebrow">НАСТРОЙКА СТРУКТУРЫ</div>
      <h2 id="organization-change-heading">Изменения структуры</h2><p className="detail-muted">Добавление, удаление, переименование и перемещение сохраняются с историей. {direct?'Администратор применяет их без решения директора.':'Для применения нужно решение генерального директора.'}</p></div>
      <FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true"/></div>
      {canPrepare&&node&&node.kind==='unit'&&<Dialog.Root open={addOpen} onOpenChange={(value)=>{setAddOpen(value);setError(null);}}><Dialog.Trigger asChild><button type="button" className="primary-button"><FontAwesomeIcon icon={faPlus} aria-hidden="true"/> Добавить должность или отдел</button></Dialog.Trigger><Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog" aria-describedby="organization-add-description"><div className="staffing-dialog-heading"><div><Dialog.Title>Добавить в подразделение</Dialog.Title><Dialog.Description id="organization-add-description">Новый элемент появится {direct?'после сохранения и наступления указанной даты':'после утверждения генеральным директором'}.</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="workspace-alert" role="alert">{error}</div>}<form onSubmit={create}><div className="staffing-form-grid"><label className="staffing-wide">Название<input name="newName" minLength={2} maxLength={200} required/></label><label>Тип<select name="newKind" defaultValue="position"><option value="position">Должность</option><option value="unit">Отдел / департамент</option></select></label><label>Дата вступления<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label><label className="staffing-wide">Основание<textarea name="basis" minLength={3} maxLength={2000} required rows={4}/></label></div><div className="staffing-dialog-actions"><Dialog.Close asChild><button className="secondary-button" type="button">Отмена</button></Dialog.Close><button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':direct?'Применить':'Отправить директору'}</button></div></form></Dialog.Content></ReducedMotionConfig></Dialog.Portal></Dialog.Root>}
    {canPrepare&&node&&node.id!=='ceo'&&node.status!=='reorganized'&&canChangeNode&&<div className="organization-change-action">
      <p><strong>{node.name}</strong><span>{node.status==='archived'?'Ветка архивирована':'Ветка действует'}</span></p>
      <div className="organization-change-buttons"><button type="button" className="secondary-button" onClick={()=>{setEditAction('rename');setEditOpen(true);}}><FontAwesomeIcon icon={faPen} aria-hidden="true"/> Переименовать</button><button type="button" className="secondary-button" onClick={()=>{setEditAction('move');setEditOpen(true);}}><FontAwesomeIcon icon={faArrowsUpDown} aria-hidden="true"/> Переместить</button></div>
      <Dialog.Root open={open} onOpenChange={(value)=>{setOpen(value);setError(null);}}><Dialog.Trigger asChild>
        <button type="button" className="secondary-button" disabled={hasPending}><FontAwesomeIcon
          icon={action==='archive'?faArchive:faRotateLeft} aria-hidden="true"/>{hasPending?'Проект уже подготовлен':action==='archive'?'Подготовить удаление':'Подготовить восстановление'}</button>
      </Dialog.Trigger><Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content
        className="staffing-dialog" aria-describedby="organization-dialog-description"><div className="staffing-dialog-heading"><div>
        <Dialog.Title>{action==='archive'?'Архивировать ветку':'Восстановить ветку'}</Dialog.Title>
        <Dialog.Description id="organization-dialog-description">{node.name}. Изменение сохранит историческую структуру. {direct?'Администратор применит его без решения директора.':'Требуется решение генерального директора.'}</Dialog.Description>
        </div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
        {error&&<div className="workspace-alert" role="alert">{error}</div>}
        <form onSubmit={create}><div className="staffing-form-grid"><label>Дата вступления в силу<input name="effectiveDate"
          type="date" min={localDate()} defaultValue={localDate()} required/></label><label className="staffing-wide">Основание
          <textarea name="basis" minLength={3} maxLength={2000} required rows={4}/></label></div><div className="staffing-dialog-actions">
          <Dialog.Close asChild><button className="secondary-button" type="button">Отмена</button></Dialog.Close><button className="primary-button"
            type="submit" disabled={busy}>{busy?'Сохраняем…':direct?'Применить':'Отправить директору'}</button></div></form>
      </Dialog.Content></ReducedMotionConfig></Dialog.Portal></Dialog.Root>
      <Dialog.Root open={editOpen} onOpenChange={(value)=>{setEditOpen(value);setError(null);}}><Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="staffing-dialog" aria-describedby="organization-edit-description"><div className="staffing-dialog-heading"><div><Dialog.Title>{editAction==='rename'?'Переименовать элемент':'Переместить в другое подразделение'}</Dialog.Title><Dialog.Description id="organization-edit-description">{direct?'Администратор применит изменение без решения директора.':'Изменение будет отправлено генеральному директору на утверждение.'}</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>{error&&<div className="workspace-alert" role="alert">{error}</div>}<form onSubmit={create}><div className="staffing-form-grid">{editAction==='rename'?<label className="staffing-wide">Новое название<input name="newName" defaultValue={node.name} minLength={2} maxLength={200} required/></label>:<label className="staffing-wide">Новое родительское подразделение<select name="newParentId" required defaultValue=""><option value="" disabled>Выберите подразделение</option>{units(roots).filter((item)=>item.id!==node.id&&!contains(node,item.id)).map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<label>Дата вступления<input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required/></label><label className="staffing-wide">Основание<textarea name="basis" minLength={3} maxLength={2000} required rows={4}/></label></div><div className="staffing-dialog-actions"><Dialog.Close asChild><button className="secondary-button" type="button">Отмена</button></Dialog.Close><button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':direct?'Применить':'Отправить директору'}</button></div></form></Dialog.Content></ReducedMotionConfig></Dialog.Portal></Dialog.Root>
    </div>}
    {requests.length>0?<ul className="access-policy-list organization-request-list">{requests.slice(0,8).map((item)=><li key={item.id}>
      <span><strong>{actionLabel[item.action]} · {item.nodeName}</strong><small>{statusLabel[item.status]} · с {item.effectiveDate} · {item.createdByName}</small></span>
      {item.status==='applied'&&<FontAwesomeIcon icon={faCircleCheck} aria-label="Применено"/>}
      {(session.user.role==='general_director'||direct)&&item.status==='pending_approval'&&(verified||direct?<OrganizationDecisionForm request={item} session={session}
        onChanged={onChanged}/>:null)}</li>)}</ul>:<p className="detail-muted">Проектов изменения структуры пока нет.</p>}
    {session.user.role==='general_director'&&pending.length>0&&!verified&&(
      <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil}/>
    )}
  </section>;
}
