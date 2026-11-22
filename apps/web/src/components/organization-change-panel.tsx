'use client';

import { useState,type FormEvent } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArchive,faCircleCheck,faClockRotateLeft,faRotateLeft,faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,OrganizationChangeRequest,OrganizationNode } from '@ttl-hr/contracts';
import { ApiError,createOrganizationChangeRequest,decideOrganizationChangeRequest } from '@/lib/api';
import { ReauthBox } from './reauth-box';

const actionLabel={archive:'Архивирование',restore:'Восстановление'} as const;
const statusLabel={pending_approval:'Ожидает решения',approved:'Запланировано',applied:'Применено',
  rejected:'Отклонено',conflicted:'Конфликт'} as const;

function localDate():string{return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());}

function DecisionForm({request,session,onChanged}:{request:OrganizationChangeRequest;session:AuthSession;
  onChanged:()=>Promise<void>}){
  const [decision,setDecision]=useState<'approve'|'reject'>('approve');
  const [orderNumber,setOrderNumber]=useState('');const [orderDate,setOrderDate]=useState(localDate());
  const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError(null);
    try{
      await decideOrganizationChangeRequest(request.id,{decision,reason:reason||undefined,
        orderNumber:decision==='approve'?orderNumber:undefined,orderDate:decision==='approve'?orderDate:undefined},session.csrfToken);
      await onChanged();
    }catch(cause){setError(cause instanceof ApiError?cause.message:'Не удалось записать решение.');}
    finally{setBusy(false);}
  }
  return <form className="approval-decision-form organization-decision-form" onSubmit={submit}>
    {error&&<p className="field-error" role="alert">{error}</p>}
    <fieldset><legend>Решение</legend><label><input type="radio" checked={decision==='approve'}
      onChange={()=>setDecision('approve')}/> Утвердить</label><label><input type="radio" checked={decision==='reject'}
      onChange={()=>setDecision('reject')}/> Отклонить</label></fieldset>
    {decision==='approve'?<div className="approval-order-fields"><label>Номер приказа<input required maxLength={100}
      value={orderNumber} onChange={(event)=>setOrderNumber(event.target.value)}/></label><label>Дата приказа<input required
      type="date" value={orderDate} onChange={(event)=>setOrderDate(event.target.value)}/></label></div>:
      <label>Причина отклонения<textarea required minLength={3} maxLength={1000} rows={2} value={reason}
        onChange={(event)=>setReason(event.target.value)}/></label>}
    <button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':'Записать решение'}</button>
  </form>;
}

export function OrganizationChangePanel({session,node,requests,onChanged}:{session:AuthSession;node:OrganizationNode|null;
  requests:OrganizationChangeRequest[];onChanged:()=>Promise<void>}){
  const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  const [verifiedUntil,setVerifiedUntil]=useState<string|null>(null);
  const canPrepare=['hr_admin','hr_specialist'].includes(session.user.role);
  const pending=requests.filter((item)=>item.status==='pending_approval');
  const verified=verifiedUntil!==null&&new Date(verifiedUntil)>new Date();
  const action=node?.status==='archived'?'restore':'archive';
  const hasPending=node?pending.some((item)=>item.nodeId===node.id):false;
  const canChangeNode=Boolean(node&&(node.status==='archived'||node.effectiveStatus==='active'));

  async function create(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!node)return;const data=new FormData(event.currentTarget);setBusy(true);setError(null);
    try{
      await createOrganizationChangeRequest({nodeId:node.id,action,effectiveDate:String(data.get('effectiveDate')),
        basis:String(data.get('basis')),idempotencyKey:`org-${crypto.randomUUID()}`},session.csrfToken);
      setOpen(false);await onChanged();
    }catch(cause){setError(cause instanceof ApiError?cause.message:'Не удалось подготовить проект.');}
    finally{setBusy(false);}
  }

  if(!canPrepare&&session.user.role!=='general_director'&&requests.length===0)return null;
  return <section className="employee-info-panel organization-change-panel" aria-labelledby="organization-change-heading">
    <div className="access-action-heading"><div><div className="section-eyebrow">ЖИЗНЕННЫЙ ЦИКЛ</div>
      <h2 id="organization-change-heading">Изменения структуры</h2><p className="detail-muted">Архивирование не удаляет историю и вступает в силу только после решения генерального директора.</p></div>
      <FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true"/></div>
    {canPrepare&&node&&node.id!=='ceo'&&node.status!=='reorganized'&&canChangeNode&&<div className="organization-change-action">
      <p><strong>{node.name}</strong><span>{node.status==='archived'?'Ветка архивирована':'Ветка действует'}</span></p>
      <Dialog.Root open={open} onOpenChange={(value)=>{setOpen(value);setError(null);}}><Dialog.Trigger asChild>
        <button type="button" className="secondary-button" disabled={hasPending}><FontAwesomeIcon
          icon={action==='archive'?faArchive:faRotateLeft} aria-hidden="true"/>{hasPending?'Проект уже подготовлен':action==='archive'?'Подготовить архивирование':'Подготовить восстановление'}</button>
      </Dialog.Trigger><Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content
        className="staffing-dialog" aria-describedby="organization-dialog-description"><div className="staffing-dialog-heading"><div>
        <Dialog.Title>{action==='archive'?'Архивировать ветку':'Восстановить ветку'}</Dialog.Title>
        <Dialog.Description id="organization-dialog-description">{node.name}. Изменение сохранит историческую структуру и требует приказа генерального директора.</Dialog.Description>
        </div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
        {error&&<div className="workspace-alert" role="alert">{error}</div>}
        <form onSubmit={create}><div className="staffing-form-grid"><label>Дата вступления в силу<input name="effectiveDate"
          type="date" min={localDate()} defaultValue={localDate()} required/></label><label className="staffing-wide">Основание
          <textarea name="basis" minLength={3} maxLength={2000} required rows={4}/></label></div><div className="staffing-dialog-actions">
          <Dialog.Close asChild><button className="secondary-button" type="button">Отмена</button></Dialog.Close><button className="primary-button"
            type="submit" disabled={busy}>{busy?'Отправляем…':'Отправить директору'}</button></div></form>
      </Dialog.Content></ReducedMotionConfig></Dialog.Portal></Dialog.Root>
    </div>}
    {requests.length>0?<ul className="access-policy-list organization-request-list">{requests.slice(0,8).map((item)=><li key={item.id}>
      <span><strong>{actionLabel[item.action]} · {item.nodeName}</strong><small>{statusLabel[item.status]} · с {item.effectiveDate} · {item.createdByName}</small></span>
      {item.status==='applied'&&<FontAwesomeIcon icon={faCircleCheck} aria-label="Применено"/>}
      {session.user.role==='general_director'&&item.status==='pending_approval'&&(verified?<DecisionForm request={item} session={session}
        onChanged={onChanged}/>:null)}</li>)}</ul>:<p className="detail-muted">Проектов изменения структуры пока нет.</p>}
    {session.user.role==='general_director'&&pending.length>0&&!verified&&(
      <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil}/>
    )}
  </section>;
}
