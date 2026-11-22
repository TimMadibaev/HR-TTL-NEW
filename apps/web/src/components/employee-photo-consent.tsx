'use client';

import { useEffect, useState, type FormEvent } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCamera, faCircleCheck, faCircleExclamation, faRotateRight, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, EmployeePhotoConsent as PhotoConsent } from '@ttl-hr/contracts';
import { getPhotoConsent, recordPhotoConsent } from '@/lib/photo-consent';

const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',
  timeZone:'Asia/Dushanbe'}).format(new Date(value));

export function EmployeePhotoConsent({employeeId,session,visible}:{employeeId:string;session:AuthSession;visible:boolean}) {
  const [consent,setConsent]=useState<PhotoConsent|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [open,setOpen]=useState(false);
  const [basis,setBasis]=useState('');
  const [refresh,setRefresh]=useState(0);
  const canWrite=session.user.role==='hr_specialist' || session.user.role==='hr_admin';
  const decision=consent?.active ? 'revoke' : 'grant';

  useEffect(()=>{
    if(!visible)return;
    let active=true;
    getPhotoConsent(employeeId).then((value)=>{if(active){setConsent(value);setError(null);}})
      .catch((cause:unknown)=>{if(active)setError(cause instanceof Error?cause.message:'Состояние согласия не загрузилось.');});
    return()=>{active=false;};
  },[employeeId,refresh,visible]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy||basis.trim().length<3)return;
    setBusy(true);setError(null);setNotice(null);
    try{
      const saved=await recordPhotoConsent(employeeId,{decision,basis:basis.trim()},session.csrfToken);
      setConsent(saved);setOpen(false);setBasis('');
      setNotice(decision==='grant'
        ?'Согласие зафиксировано. Фотография доступна для QR-проверки и печати удостоверения.'
        :'Согласие отозвано. Фотография больше не выдаётся публично и печатному агенту.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Решение не сохранено.');}
    finally{setBusy(false);}
  }

  return <section className="employee-info-panel photo-consent-panel" aria-labelledby="photo-consent-heading">
    <div className="photo-consent-heading"><div><div className="section-eyebrow">ФОТОГРАФИЯ УДОСТОВЕРЕНИЯ</div>
      <h2 id="photo-consent-heading">Согласие на использование</h2>
      <p>Без действующего согласия фотография не попадёт в QR-карточку и задание InDesign.</p></div>
      <div className="photo-consent-heading-actions">{visible&&<button type="button" className="icon-button"
        aria-label="Обновить состояние согласия" title="Обновить состояние согласия"
        onClick={()=>setRefresh((value)=>value+1)}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/></button>}
        <FontAwesomeIcon icon={faCamera} aria-hidden="true"/></div></div>
    {!visible?<p className="detail-muted">Нет доступа к фотографии и сведениям о согласии.</p>:<>
      {error&&<div className="form-error" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true"/> {error}</div>}
      {notice&&<div className="approval-success" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true"/> {notice}</div>}
      {!consent?<p className="detail-muted" aria-live="polite">Проверяем состояние согласия…</p>:<div className="photo-consent-content">
        <div className={`photo-consent-status ${consent.active?'is-active':'is-inactive'}`}>
          <span aria-hidden="true"><FontAwesomeIcon icon={consent.active?faCircleCheck:faCircleExclamation}/></span>
          <div><strong>{consent.active?'Согласие действует':'Согласие не действует'}</strong>
            <p>{consent.active?'Фотография разрешена для действующего удостоверения и печати.':
              'QR-карточка и печатное задание формируются без фотографии.'}</p></div></div>
        <dl className="photo-consent-meta"><div><dt>Проверенная фотография</dt><dd>{consent.hasPublishablePhoto?'Загружена':'Не загружена'}</dd></div>
          <div><dt>Последнее решение</dt><dd>{consent.recordedAt?dateTime(consent.recordedAt):'Не фиксировалось'}</dd></div>
          <div><dt>Зафиксировал</dt><dd>{consent.actorName??'—'}</dd></div>
          <div><dt>Основание</dt><dd>{consent.basis??'—'}</dd></div></dl>
        {canWrite&&<Dialog.Root open={open} onOpenChange={(value)=>{setOpen(value);setBasis('');setError(null);}}>
          <Dialog.Trigger asChild><button className={consent.active?'secondary-button':'primary-button'} type="button"
            disabled={!consent.active&&!consent.hasPublishablePhoto}>{consent.active?'Отозвать согласие':'Зафиксировать согласие'}</button></Dialog.Trigger>
          <Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="photo-consent-dialog"
            aria-describedby="photo-consent-description"><div className="photo-consent-dialog-head"><div><Dialog.Title>
              {decision==='grant'?'Зафиксировать согласие':'Отозвать согласие'}</Dialog.Title><Dialog.Description id="photo-consent-description">
              {decision==='grant'?'После сохранения фотография станет доступна в QR-карточке и одноразовом задании InDesign.':
                'Доступ к фотографии будет закрыт сразу после сохранения решения.'}</Dialog.Description></div>
              <Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно">
                <FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
            <form className="photo-consent-form" onSubmit={(event)=>void submit(event)}><label htmlFor="photo-consent-basis">Основание
              <textarea id="photo-consent-basis" required minLength={3} maxLength={1000} rows={4} value={basis}
                onChange={(event)=>setBasis(event.target.value)} placeholder={decision==='grant'?'Например: письменное согласие сотрудника от 22.11.2026':'Например: заявление сотрудника об отзыве согласия'}/></label>
              <p className="field-hint">Укажите, на основании какого документа или заявления принято решение.</p>
              <div className="photo-consent-dialog-actions"><Dialog.Close asChild><button className="secondary-button" type="button" disabled={busy}>Отмена</button></Dialog.Close>
                <button className="primary-button" type="submit" disabled={busy||basis.trim().length<3}>{busy?'Сохраняем…':'Сохранить решение'}</button></div></form>
          </Dialog.Content></ReducedMotionConfig></Dialog.Portal>
        </Dialog.Root>}
        {canWrite&&!consent.active&&!consent.hasPublishablePhoto&&<p className="field-hint">Сначала загрузите фотографию JPG или PNG в разделе «Документы» и дождитесь проверки.</p>}
      </div>}
    </>}
  </section>;
}
