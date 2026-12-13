'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBell, faCheckDouble, faChevronRight, faFileCircleExclamation, faFileContract,
  faRotateRight, faTriangleExclamation, faUserClock } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, Notification } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { announceNotificationChange, getNotifications, readAllNotifications, readNotification } from '@/lib/notifications';
import { EmployeeShell } from './employee-shell';

type Filter='all'|'unread';
const date=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'Asia/Dushanbe'}).format(new Date(`${value}T12:00:00+05:00`));
const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dushanbe'}).format(new Date(value));
const icons={document_expiring:faFileCircleExclamation,contract_expiring:faFileContract,probation_expiring:faUserClock};

function Center({session}:{session:AuthSession}){
  const router=useRouter();const[items,setItems]=useState<Notification[]|null>(null);const[filter,setFilter]=useState<Filter>('all');
  const[error,setError]=useState<string|null>(null);const[message,setMessage]=useState<string|null>(null);const[busy,setBusy]=useState(false);
  const load=useCallback(async()=>{try{const value=await getNotifications(filter);setError(null);setItems(value);}catch(cause){
    if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить уведомления.');}},[filter,router]);
  useEffect(()=>{let active=true;getNotifications(filter).then((value)=>{if(active){setError(null);setItems(value);}}).catch((cause:unknown)=>{
    if(!active)return;if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить уведомления.');});return()=>{active=false;};},[filter,router]);
  async function markAll(){if(busy)return;setBusy(true);setError(null);setMessage(null);try{const count=await readAllNotifications(session.csrfToken);
    setMessage(count?`Прочитано уведомлений: ${count}.`:'Новых уведомлений нет.');announceNotificationChange();await load();}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось отметить уведомления.');}finally{setBusy(false);}}
  async function open(event:React.MouseEvent<HTMLAnchorElement>,item:Notification){if(item.readAt)return;event.preventDefault();setBusy(true);
    try{await readNotification(item.id,session.csrfToken);announceNotificationChange();router.push(item.href);}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось открыть уведомление.');setBusy(false);}}
  const unread=items?.filter((item)=>!item.readAt).length??0;
  return <>
    <div className="content-heading notification-heading"><div><div className="section-eyebrow">КАДРОВЫЕ СРОКИ</div><h1>Центр уведомлений</h1><p>Напоминания о документах, срочных договорах и испытательных сроках.</p></div><div className="notification-heading-actions"><button className="secondary-button" type="button" onClick={()=>void load()}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Обновить</button><button className="primary-button" type="button" disabled={busy||unread===0} onClick={()=>void markAll()}><FontAwesomeIcon icon={faCheckDouble} aria-hidden="true"/> Прочитать все</button></div></div>
    <div className="notification-summary" role="note"><span className="notification-summary-icon"><FontAwesomeIcon icon={faBell} aria-hidden="true"/></span><span><strong>{unread===0?'Новых уведомлений нет':`Непрочитанных: ${unread}`}</strong><small>Система создаёт одно напоминание для каждого контрольного срока и не дублирует его.</small></span></div>
    <div className="approval-tabs notification-tabs" aria-label="Фильтр уведомлений"><button className={filter==='all'?'approval-tab approval-tab-active':'approval-tab'} type="button" aria-pressed={filter==='all'} onClick={()=>{setItems(null);setFilter('all');}}>Все</button><button className={filter==='unread'?'approval-tab approval-tab-active':'approval-tab'} type="button" aria-pressed={filter==='unread'} onClick={()=>{setItems(null);setFilter('unread');}}>Непрочитанные</button></div>
    <div aria-live="polite">{message&&<div className="approval-success notification-feedback" role="status">{message}</div>}{error&&<div className="workspace-alert notification-feedback" role="alert"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><span>{error}</span></div>}</div>
    <section className="notification-center" aria-label="Список уведомлений">{!items?<div className="employee-empty" aria-live="polite">Загружаем уведомления…</div>:items.length===0?<div className="employee-empty"><h2>{filter==='unread'?'Всё прочитано':'Уведомлений пока нет'}</h2><p>{filter==='unread'?'Новые напоминания появятся здесь автоматически.':'Система покажет здесь ближайшие кадровые сроки.'}</p></div>:<ul className="notification-list">{items.map((item)=><li className={`notification-card${item.readAt?'':' notification-card-unread'}`} key={item.id}><span className="notification-type-icon"><FontAwesomeIcon icon={icons[item.type]} aria-hidden="true"/></span><span className="notification-copy"><span className="notification-title-row"><strong>{item.title}</strong>{!item.readAt&&<span className="notification-new">Новое</span>}</span><p>{item.body}</p><small>Контрольная дата: {date(item.dueOn)} · создано {dateTime(item.createdAt)}</small></span><Link className="notification-open" href={item.href} aria-label={`${item.title}. Открыть карточку сотрудника`} onClick={(event)=>void open(event,item)}><span>Открыть</span><FontAwesomeIcon icon={faChevronRight} aria-hidden="true"/></Link></li>)}</ul>}</section>
  </>;
}

export function NotificationsWorkspace(){return <EmployeeShell section="notifications">{(session)=><Center session={session}/>}</EmployeeShell>;}
