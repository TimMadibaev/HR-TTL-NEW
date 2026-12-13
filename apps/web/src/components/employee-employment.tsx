'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faAddressCard, faCircleCheck, faFileContract, faPrint, faRotate } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, EmployeeIdCard, LaborContract } from '@ttl-hr/contracts';
import { createContractDraft, createIdCard, createPrintJob, getContracts, getCredentialTemplates, getIdCards,
  publishIdCard, revokeIdCard } from '@/lib/employment';

const date=(value:string)=>value.split('-').reverse().join('.');
const contractStatus:Record<string,string>={draft:'Черновик',active:'Действует',ended:'Завершён',terminated:'Прекращён'};
const cardStatus:Record<string,string>={draft:'Черновик',published:'Действует',expired:'Истёк',revoked:'Отозван'};

export function EmployeeEmployment({employeeId,employeeStatus,session,onDraft}:{employeeId:string;employeeStatus:string;
  session:AuthSession;onDraft:(draft:{id:string;label:string})=>void}) {
  const canEdit=['hr_specialist','hr_admin'].includes(session.user.role);const active=employeeStatus==='active';
  const [contracts,setContracts]=useState<LaborContract[]>([]);const [cards,setCards]=useState<EmployeeIdCard[]>([]);
  const [templates,setTemplates]=useState<Array<{id:string;version:string;pdfPreset:string}>>([]);
  const [mode,setMode]=useState<'contract'|'card'|null>(null);const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);const [notice,setNotice]=useState<string|null>(null);
  const load=useCallback(async()=>{const [nextContracts,nextCards,nextTemplates]=await Promise.all([
    getContracts(employeeId),getIdCards(employeeId),canEdit?getCredentialTemplates():Promise.resolve([])]);
    setContracts(nextContracts);setCards(nextCards);setTemplates(nextTemplates);},[employeeId,canEdit]);
  useEffect(()=>{let mounted=true;Promise.all([
    getContracts(employeeId),getIdCards(employeeId),canEdit?getCredentialTemplates():Promise.resolve([]),
  ]).then(([nextContracts,nextCards,nextTemplates])=>{if(mounted){setContracts(nextContracts);setCards(nextCards);
    setTemplates(nextTemplates);}}).catch((cause:unknown)=>{if(mounted)setError(cause instanceof Error?cause.message:'Сведения не загрузились.');});
    return()=>{mounted=false;};},[employeeId,canEdit]);

  async function contractSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy)return;const data=new FormData(event.currentTarget);setBusy(true);setError(null);
    try {const result=await createContractDraft(employeeId,{number:String(data.get('number')),type:String(data.get('type')) as 'permanent'|'fixed_term',
      signedAt:String(data.get('signedAt')),effectiveFrom:String(data.get('effectiveFrom')),
      ...(data.get('effectiveTo')?{effectiveTo:String(data.get('effectiveTo'))}:{}),
      ...(data.get('probationUntil')?{probationUntil:String(data.get('probationUntil'))}:{}),basis:String(data.get('basis'))},session.csrfToken);
      setMode(null);onDraft({id:result.draftId,label:'Проект трудового договора создан.'});}
    catch(cause){setError(cause instanceof Error?cause.message:'Проект договора не сохранён.');}finally{setBusy(false);}
  }
  async function cardSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy)return;const data=new FormData(event.currentTarget);setBusy(true);setError(null);
    try {await createIdCard(employeeId,{employeeCode:String(data.get('employeeCode')),issueDate:String(data.get('issueDate')),
      validUntil:String(data.get('validUntil')),fullNameTg:String(data.get('fullNameTg')),positionTg:String(data.get('positionTg')),
      departmentTg:String(data.get('departmentTg'))},session.csrfToken);setMode(null);await load();setNotice('Черновик удостоверения создан. Проверьте данные перед публикацией.');}
    catch(cause){setError(cause instanceof Error?cause.message:'Удостоверение не сохранено.');}finally{setBusy(false);}
  }
  async function action(operation:()=>Promise<unknown>,message:string){if(busy)return;setBusy(true);setError(null);setNotice(null);
    try{await operation();await load();setNotice(message);}catch(cause){setError(cause instanceof Error?cause.message:'Операция не выполнена.');}finally{setBusy(false);}}

  return <section className="employment-workspace" aria-labelledby="employment-heading"><div className="employment-heading"><div><div className="section-eyebrow">ТРУДОВЫЕ ОТНОШЕНИЯ</div><h2 id="employment-heading">Договор и удостоверение</h2><p>История юридических оснований и служебных удостоверений сотрудника.</p></div>{canEdit&&active&&<div className="employment-actions"><button className="secondary-button" type="button" onClick={()=>setMode(mode==='contract'?null:'contract')}><FontAwesomeIcon icon={faFileContract} /> Новый договор</button><button className="secondary-button" type="button" onClick={()=>setMode(mode==='card'?null:'card')}><FontAwesomeIcon icon={faAddressCard} /> Новое удостоверение</button></div>}</div>
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="approval-success" role="status"><FontAwesomeIcon icon={faCircleCheck} /> {notice}</p>}
    {mode==='contract'&&<form className="employment-form" onSubmit={contractSubmit}><h3>Проект трудового договора</h3><div className="employment-form-grid"><label>Номер договора<input name="number" required maxLength={100}/></label><label>Вид договора<select name="type" defaultValue="permanent"><option value="permanent">Бессрочный</option><option value="fixed_term">Срочный</option></select></label><label>Дата подписания<input name="signedAt" required type="date"/></label><label>Дата начала<input name="effectiveFrom" required type="date"/></label><label>Дата окончания<input name="effectiveTo" type="date"/><small>Только для срочного договора</small></label><label>Испытание до<input name="probationUntil" type="date"/></label></div><label>Основание<textarea name="basis" required minLength={3} maxLength={2000} rows={3}/></label><div className="termination-form-actions"><button className="primary-button" disabled={busy}>{busy?'Сохраняем…':'Создать проект'}</button><button className="secondary-button" type="button" onClick={()=>setMode(null)}>Отмена</button></div></form>}
    {mode==='card'&&<form className="employment-form" onSubmit={cardSubmit}><h3>Черновик удостоверения</h3><p className="detail-muted">Русские ФИО и должность берутся из карточки. Таджикский текст вводится отдельно — система не копирует русский автоматически.</p><div className="employment-form-grid"><label>Табельный код<input name="employeeCode" required pattern="[A-Za-z0-9._-]+" maxLength={50}/></label><label>Дата выдачи<input name="issueDate" required type="date"/></label><label>Действительно до<input name="validUntil" required type="date"/></label><label>ФИО на таджикском<input name="fullNameTg" required maxLength={240}/></label><label>Должность на таджикском<input name="positionTg" required maxLength={240}/></label><label>Подразделение на таджикском<input name="departmentTg" required maxLength={240}/></label></div><div className="termination-form-actions"><button className="primary-button" disabled={busy}>{busy?'Сохраняем…':'Создать черновик'}</button><button className="secondary-button" type="button" onClick={()=>setMode(null)}>Отмена</button></div></form>}
    <div className="employment-grid"><div className="employee-info-panel"><h3><FontAwesomeIcon icon={faFileContract}/> Трудовые договоры</h3>{contracts.length?<ul className="employment-list">{contracts.map(item=><li key={item.id}><span><strong>№ {item.number}</strong><small>{item.type==='permanent'?'Бессрочный':'Срочный'} · с {date(item.effectiveFrom)}{item.effectiveTo?` по ${date(item.effectiveTo)}`:''}</small></span><span className={`record-status record-status-${item.status}`}>{contractStatus[item.status]}</span></li>)}</ul>:<p className="detail-muted">Договоры ещё не внесены.</p>}</div>
      <div className="employee-info-panel"><h3><FontAwesomeIcon icon={faAddressCard}/> Удостоверения</h3>{cards.length?<ul className="employment-list">{cards.map(item=><li key={item.id}><span><strong>{item.employeeCode}</strong><small>Выдано {date(item.issueDate)} · до {date(item.validUntil)}</small><small>{item.fullNameTg}</small></span><span className={`record-status record-status-${item.status}`}>{cardStatus[item.status]}</span>{canEdit&&item.status==='draft'&&<button className="secondary-button compact-button" disabled={busy} onClick={()=>void action(()=>publishIdCard(item.id,session.csrfToken),'Удостоверение опубликовано и QR-код активирован.')}><FontAwesomeIcon icon={faRotate}/> Опубликовать</button>}{canEdit&&item.status==='published'&&<><button className="secondary-button compact-button" disabled={busy||!templates[0]} onClick={()=>void action(()=>createPrintJob({cardId:item.id,templateId:templates[0]!.id,copies:1,idempotencyKey:`web-${crypto.randomUUID()}`},session.csrfToken),'Задание передано агенту InDesign.')}><FontAwesomeIcon icon={faPrint}/> В очередь печати</button><button className="text-danger-button" disabled={busy} onClick={()=>{const reason=window.prompt('Причина отзыва удостоверения');if(reason&&reason.trim().length>=3)void action(()=>revokeIdCard(item.id,reason.trim(),session.csrfToken),'Удостоверение отозвано.');}}>Отозвать</button></>}</li>)}</ul>:<p className="detail-muted">Удостоверения ещё не выпускались.</p>}{canEdit&&cards.some(item=>item.status==='published')&&!templates.length&&<p className="field-hint">Для печати администратор должен утвердить шаблон InDesign.</p>}</div></div>
  </section>;
}
