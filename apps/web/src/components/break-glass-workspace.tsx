'use client';

import { useCallback,useEffect,useMemo,useState,type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence,motion } from 'motion/react';
import { ReducedMotionConfig,spring,transition,useTempoTransition } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCircleCheck,faClock,faKey,faLock,faRotateRight,faShieldHalved,faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,BreakGlassRequest,BreakGlassScope,CreateBreakGlassRequest } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { activateBreakGlassRequest,closeBreakGlassRequest,createBreakGlassRequest,decideBreakGlassRequest,getBreakGlassRequests } from '@/lib/break-glass';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';

const scopeLabels:Record<BreakGlassScope,string>={vps_shell:'Командная строка VPS',database_readonly:'База данных — только чтение',
  container_diagnostics:'Диагностика контейнеров',key_recovery:'Восстановление или ротация ключа'};
const statusLabels:Record<BreakGlassRequest['status'],string>={pending:'Ожидает решения',approved:'Одобрено',active:'Активно',denied:'Отклонено',expired:'Истекло',closed:'Закрыто'};
const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dushanbe'}).format(new Date(value));

function Center({session}:{session:AuthSession}){
  const router=useRouter();const [items,setItems]=useState<BreakGlassRequest[]|null>(null);const [verifiedUntil,setVerifiedUntil]=useState<string|null>(null);
  const [busy,setBusy]=useState<string|null>(null);const [error,setError]=useState<string|null>(null);const [message,setMessage]=useState<string|null>(null);
  const move=useTempoTransition(spring.reflow);const fade=useTempoTransition(transition.fade);
  const verified=Boolean(verifiedUntil&&new Date(verifiedUntil)>new Date());
  const load=useCallback(async()=>{try{const data=await getBreakGlassRequests();setItems(data.items);setError(null);}catch(cause){
    if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}setError(cause instanceof Error?cause.message:'Не удалось загрузить заявки.');}},[router]);
  useEffect(()=>{let active=true;getBreakGlassRequests().then((data)=>{if(active){setItems(data.items);setError(null);}}).catch((cause:unknown)=>{
    if(!active)return;if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить заявки.');});return()=>{active=false;};},[router]);
  const openCount=useMemo(()=>items?.filter((item)=>['pending','approved','active'].includes(item.status)).length??0,[items]);
  async function perform(key:string,action:()=>Promise<unknown>,success:string){setBusy(key);setError(null);setMessage(null);try{await action();setMessage(success);await load();}
    catch(cause){setError(cause instanceof Error?cause.message:'Операция не выполнена.');}finally{setBusy(null);}}
  async function create(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);
    const input:CreateBreakGlassRequest={scope:String(data.get('scope')) as BreakGlassScope,target:String(data.get('target')),
      reason:String(data.get('reason')),ticketReference:String(data.get('ticketReference')),requestedMinutes:Number(data.get('requestedMinutes')) as 15|30|45|60};
    await perform('create',()=>createBreakGlassRequest(input,session.csrfToken),'Заявка направлена генеральному директору.');event.currentTarget.reset();}
  async function decide(event:FormEvent<HTMLFormElement>,item:BreakGlassRequest){event.preventDefault();const data=new FormData(event.currentTarget);
    const decision=String(data.get('decision')) as 'approve'|'deny';await perform(`${item.id}:decision`,()=>decideBreakGlassRequest(item.id,{decision,
      approvedMinutes:decision==='approve'?Number(data.get('approvedMinutes')) as 15|30|45|60:undefined,reason:String(data.get('reason'))},session.csrfToken),
    decision==='approve'?'Аварийное окно одобрено.':'Заявка отклонена.');}
  async function activate(event:FormEvent<HTMLFormElement>,item:BreakGlassRequest){event.preventDefault();const data=new FormData(event.currentTarget);
    await perform(`${item.id}:activate`,()=>activateBreakGlassRequest(item.id,String(data.get('account')),session.csrfToken),'Аварийное окно активировано. Контролируйте срок и отключите внешнюю учётную запись после работ.');}
  async function close(event:FormEvent<HTMLFormElement>,item:BreakGlassRequest){event.preventDefault();const data=new FormData(event.currentTarget);
    await perform(`${item.id}:close`,()=>closeBreakGlassRequest(item.id,String(data.get('summary')),session.csrfToken),'Аварийное окно закрыто и зафиксировано в аудите.');}
  return <>
    <div className="content-heading break-glass-heading"><div><div className="section-eyebrow">КРИТИЧЕСКИЕ ОПЕРАЦИИ</div><h1>Аварийный доступ</h1><p>Отдельное согласование прямого доступа к инфраструктуре. Обычные права администратора его не заменяют.</p></div><button className="secondary-button" type="button" onClick={()=>void load()}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Обновить</button></div>
    <div className="break-glass-warning" role="note"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><div><strong>Система не создаёт и не хранит пароль, SSH-ключ или токен.</strong><p>После утверждения TTL IT включает отдельную аварийную учётную запись во внешнем контуре и указывает здесь только её безопасное имя. Ограничение срока должно применяться и на самом VPS, в БД или Vault.</p></div></div>
    {error&&<div className="workspace-alert operations-feedback" role="alert"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><span>{error}</span></div>}
    {message&&<div className="approval-success operations-feedback" role="status">{message}</div>}
    <section className="break-glass-summary" aria-label="Сводка аварийного доступа"><article><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true"/><span><small>Незакрытые заявки</small><strong>{items?openCount:'—'}</strong></span></article><article><FontAwesomeIcon icon={faClock} aria-hidden="true"/><span><small>Максимальное окно</small><strong>60 минут</strong></span></article><article><FontAwesomeIcon icon={faKey} aria-hidden="true"/><span><small>Секреты в HR-системе</small><strong>Не хранятся</strong></span></article></section>
    {!verified?<section className="break-glass-verification"><div><h2>Подтверждение для действий</h2><p>Просмотр доступен сразу. Создание, решение, активация и закрытие требуют свежего пароля.</p></div><ReauthBox strict csrfToken={session.csrfToken} onVerified={setVerifiedUntil}/></section>:<div className="break-glass-verified" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true"/> Личность подтверждена. Критические действия доступны до {dateTime(verifiedUntil!)}.</div>}
    {session.user.role==='platform_admin'&&<section className="break-glass-create"><div><h2>Новая заявка</h2><p>Опишите только необходимый минимум доступа и укажите зарегистрированный инцидент или изменение.</p></div><form onSubmit={(event)=>void create(event)}><label>Вид доступа<select name="scope" required>{Object.entries(scopeLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Целевая система<input name="target" required minLength={3} maxLength={160} placeholder="Например, vps2-production"/></label><label>Номер заявки или инцидента<input name="ticketReference" required minLength={3} maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9._/\-]{2,79}" placeholder="INC-2026-001"/></label><label>Срок<select name="requestedMinutes" defaultValue="30"><option value="15">15 минут</option><option value="30">30 минут</option><option value="45">45 минут</option><option value="60">60 минут</option></select></label><label className="break-glass-wide">Обоснование<textarea name="reason" required minLength={20} maxLength={2000} rows={4} placeholder="Что произошло, какие действия необходимы и почему штатного доступа недостаточно"/></label><button className="primary-button break-glass-wide" type="submit" disabled={!verified||busy==='create'}><FontAwesomeIcon icon={faLock} aria-hidden="true"/> {busy==='create'?'Отправляем…':'Отправить на утверждение'}</button></form></section>}
    <section className="break-glass-list-section" aria-labelledby="break-glass-list-title"><div className="break-glass-list-heading"><div><h2 id="break-glass-list-title">Журнал заявок</h2><p>Последние 200 заявок. Записи не удаляются.</p></div></div>
      {!items?<div className="employee-empty">Загружаем журнал…</div>:items.length===0?<div className="employee-empty"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true"/><h2>Заявок пока нет</h2><p>Аварийный доступ не запрашивался.</p></div>:
      <ReducedMotionConfig><motion.ul className="break-glass-list"><AnimatePresence mode="popLayout" initial={false}>{items.map((item)=><motion.li key={item.id} layout="position" initial={{opacity:0,y:8}} animate={{opacity:1,y:0,transition:{...move,opacity:fade}}} exit={{opacity:0,scale:.96,transition:fade}} transition={move} className="break-glass-card">
        <div className="break-glass-card-head"><span className={`break-glass-status break-glass-status-${item.status}`}>{statusLabels[item.status]}</span><strong>{scopeLabels[item.scope]}</strong><span className="break-glass-ticket">{item.ticketReference}</span></div><p>{item.reason}</p><dl><div><dt>Цель</dt><dd>{item.target}</dd></div><div><dt>Запросил</dt><dd>{item.requestedByName}</dd></div><div><dt>Создано</dt><dd>{dateTime(item.createdAt)}</dd></div><div><dt>Запрошено</dt><dd>{item.requestedMinutes} мин.</dd></div>{item.approvedUntil&&<div><dt>Окно до</dt><dd>{dateTime(item.approvedUntil)}</dd></div>}{item.emergencyAccountReference&&<div><dt>Аварийная учётная запись</dt><dd className="operations-code">{item.emergencyAccountReference}</dd></div>}</dl>
        {item.decisionReason&&<div className="break-glass-note"><strong>Решение: </strong>{item.decisionReason}</div>}{item.closureSummary&&<div className="break-glass-note"><strong>Итог: </strong>{item.closureSummary}</div>}
        {item.canDecide&&<form className="break-glass-action-form" onSubmit={(event)=>void decide(event,item)}><h3>Решение генерального директора</h3><label>Решение<select name="decision" defaultValue="approve"><option value="approve">Одобрить</option><option value="deny">Отклонить</option></select></label><label>Срок<select name="approvedMinutes" defaultValue={Math.min(item.requestedMinutes,30)}>{[15,30,45,60].filter((value)=>value<=item.requestedMinutes).map((value)=><option key={value} value={value}>{value} минут</option>)}</select></label><label className="break-glass-wide">Основание решения<textarea name="reason" required minLength={10} maxLength={1000} rows={2}/></label><button className="primary-button break-glass-wide" type="submit" disabled={!verified||busy===`${item.id}:decision`}>{busy===`${item.id}:decision`?'Сохраняем…':'Записать решение'}</button></form>}
        {item.canActivate&&<form className="break-glass-action-form" onSubmit={(event)=>void activate(event,item)}><h3>Подтвердить включение внешнего доступа</h3><label className="break-glass-wide">Имя отдельной аварийной учётной записи<input name="account" required minLength={3} maxLength={120} pattern="[A-Za-z0-9][A-Za-z0-9._:@/\-]{2,119}" placeholder="bg-vps2-incident-001"/></label><button className="primary-button break-glass-wide" type="submit" disabled={!verified||busy===`${item.id}:activate`}>{busy===`${item.id}:activate`?'Активируем…':'Зафиксировать активацию'}</button></form>}
        {item.canClose&&<form className="break-glass-action-form" onSubmit={(event)=>void close(event,item)}><h3>Закрыть аварийное окно</h3><label className="break-glass-wide">Результат и подтверждение отключения учётной записи<textarea name="summary" required minLength={10} maxLength={1000} rows={3}/></label><button className="secondary-button break-glass-wide" type="submit" disabled={!verified||busy===`${item.id}:close`}>{busy===`${item.id}:close`?'Закрываем…':'Подтвердить закрытие'}</button></form>}
      </motion.li>)}</AnimatePresence></motion.ul></ReducedMotionConfig>}
    </section>
  </>;
}

export function BreakGlassWorkspace(){return <EmployeeShell section="break-glass">{(session)=>['platform_admin','general_director'].includes(session.user.role)?<Center session={session}/>:<div className="employee-empty" role="alert"><h1>Нет доступа</h1><p>Раздел доступен только администратору и генеральному директору.</p></div>}</EmployeeShell>;}
