'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCakeCandles, faChevronLeft, faChevronRight, faRotate } from '@fortawesome/free-solid-svg-icons';
import { birthdayInYear, type Birthdays } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { getBirthdays } from '@/lib/birthdays';
import { EmployeeShell } from './employee-shell';

type Birthday=Birthdays['items'][number];
const weekdayNames=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

function displayDate(value:string,options:Intl.DateTimeFormatOptions):string {
  return new Intl.DateTimeFormat('ru-RU',{...options,timeZone:'UTC'})
    .format(new Date(`${value}T12:00:00Z`));
}

function monthOffset(value:string,offset:number):string {
  const date=new Date(`${value}T12:00:00Z`);
  return new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+offset,1)).toISOString().slice(0,7)+'-01';
}

function Calendar({data,month,onMonthChange}: {data:Birthdays;month:string;onMonthChange:(month:string)=>void}) {
  const [selectedDate,setSelectedDate]=useState<string|null>(null);
  const year=Number(month.slice(0,4));
  const monthNumber=Number(month.slice(5,7));
  const firstDay=new Date(`${month}T12:00:00Z`).getUTCDay();
  const blanks=(firstDay+6)%7;
  const daysInMonth=new Date(Date.UTC(year,monthNumber,0)).getUTCDate();
  const birthdaysByDay=useMemo(()=>{
    const grouped=new Map<string,Birthday[]>();
    for(const item of data.items){
      const date=birthdayInYear(item.birthMonthDay,year);
      if(!date.startsWith(month.slice(0,7)))continue;
      grouped.set(date,[...(grouped.get(date)??[]),item]);
    }
    return grouped;
  },[data.items,year,month]);
  const selected=selectedDate?.startsWith(month.slice(0,7))?selectedDate:null;
  const dayItems=selected?birthdaysByDay.get(selected)??[]:[];
  const monthLabel=displayDate(month,{month:'long',year:'numeric'});
  return <section className="birthday-panel birthday-calendar-panel" aria-labelledby="birthday-calendar-title">
    <div className="birthday-panel-heading"><div><span className="panel-overline">КАЛЕНДАРЬ</span><h2 id="birthday-calendar-title">Даты рождения</h2></div>
      <div className="birthday-month-controls"><button type="button" className="birthday-month-button" onClick={()=>{onMonthChange(monthOffset(month,-1));setSelectedDate(null);}} aria-label="Предыдущий месяц"><FontAwesomeIcon icon={faChevronLeft}/></button><span aria-live="polite">{monthLabel}</span><button type="button" className="birthday-month-button" onClick={()=>{onMonthChange(monthOffset(month,1));setSelectedDate(null);}} aria-label="Следующий месяц"><FontAwesomeIcon icon={faChevronRight}/></button></div>
    </div>
    <div className="birthday-calendar" role="group" aria-label={`Календарь на ${monthLabel}`}>
      {weekdayNames.map((day)=><span className="birthday-weekday" key={day}>{day}</span>)}
      {Array.from({length:blanks},(_,index)=><span className="birthday-calendar-blank" key={`blank-${index}`} aria-hidden="true"/>)}
      {Array.from({length:daysInMonth},(_,index)=>{
        const day=index+1;
        const date=`${month.slice(0,7)}-${String(day).padStart(2,'0')}`;
        const count=birthdaysByDay.get(date)?.length??0;
        return <button type="button" key={date} className={`birthday-day${count?' has-birthdays':''}${date===data.today?' is-today':''}${date===selected?' is-selected':''}`}
          aria-label={`${displayDate(date,{day:'numeric',month:'long',year:'numeric'})}${count?`, дней рождения: ${count}`:', дней рождения нет'}`}
          aria-pressed={date===selected} onClick={()=>setSelectedDate(date===selected?null:date)}>
          <span>{day}</span>{count>0&&<small>{count}</small>}
        </button>;
      })}
    </div>
    <div className="birthday-calendar-detail" aria-live="polite">
      {selected?<><div className="birthday-calendar-detail-head"><strong>{displayDate(selected,{day:'numeric',month:'long',year:'numeric'})}</strong><button type="button" onClick={()=>setSelectedDate(null)}>Сбросить</button></div>
        {dayItems.length?<ul>{dayItems.map((item)=><li key={item.id}><Link href={`/employees/${encodeURIComponent(item.id)}`}>{item.fullName}</Link><span>род. {displayDate(item.birthDate,{day:'numeric',month:'long',year:'numeric'})}</span></li>)}</ul>:<p>В этот день нет дней рождения.</p>}</>
        :<p>Выберите дату в календаре, чтобы увидеть сотрудников.</p>}
    </div>
    <p className="birthday-leap-note">Для родившихся 29 февраля в невисокосный год отмечается 28 февраля.</p>
  </section>;
}

function BirthdayListItem({item,upcoming}: {item:Birthday;upcoming:boolean}) {
  return <li className={upcoming?'birthday-upcoming':undefined}>
    <Link href={`/employees/${encodeURIComponent(item.id)}`} className="birthday-person">
      <span className="birthday-date-tile"><strong>{displayDate(item.nextDate,{day:'2-digit'})}</strong><small>{displayDate(item.nextDate,{month:'short'})}</small></span>
      <span className="birthday-person-main"><strong>{item.fullName}</strong><small>Дата рождения: {displayDate(item.birthDate,{day:'numeric',month:'long',year:'numeric'})}</small></span>
      <span className="birthday-days-until">{item.daysUntil===0?'Сегодня':item.daysUntil===1?'Завтра':`Через ${item.daysUntil} дн.`}</span>
    </Link>
  </li>;
}

function BirthdayContent(){
  const router=useRouter();
  const [data,setData]=useState<Birthdays|null>(null);
  const [month,setMonth]=useState('');
  const [error,setError]=useState<string|null>(null);
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    let active=true;
    getBirthdays().then((result)=>{if(active){setData(result);setMonth((value)=>value||`${result.today.slice(0,7)}-01`);setError(null);}})
      .catch((cause:unknown)=>{
        if(!active)return;
        if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
        setError(cause instanceof Error?cause.message:'Не удалось загрузить дни рождения.');
      });
    return()=>{active=false;};
  },[router,reload]);
  return <>
    <div className="content-heading birthday-heading"><div><div className="section-eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</div><h1>Дни рождения сотрудников</h1><p>Календарь и список действующих сотрудников в пределах ваших прав доступа.</p></div>
      <button className="secondary-button" type="button" onClick={()=>{setError(null);setReload((value)=>value+1);}}><FontAwesomeIcon icon={faRotate} aria-hidden="true"/> Обновить</button>
    </div>
    {error?<div className="birthday-feedback" role="alert"><strong>Не удалось открыть дни рождения</strong><p>{error}</p><button className="secondary-button" type="button" onClick={()=>{setError(null);setReload((value)=>value+1);}}>Повторить</button></div>
      :!data||!month?<div className="birthday-feedback" role="status">Загружаем дни рождения…</div>
        :<div className="birthday-layout"><Calendar data={data} month={month} onMonthChange={setMonth}/>
          <section className="birthday-panel birthday-list-panel" aria-labelledby="birthday-list-title">
            <div className="birthday-panel-heading"><div><span className="panel-overline">ПО ДАТЕ БЛИЖАЙШЕГО ДНЯ РОЖДЕНИЯ</span><h2 id="birthday-list-title">Список сотрудников</h2><p>Первые десять выделены в списке. Дата рождения указана с годом.</p></div><span className="birthday-total">{data.items.length}</span></div>
            {data.items.length?<>
              <ol className="birthday-list" aria-label="Ближайшие дни рождения">{data.items.slice(0,10).map((item)=><BirthdayListItem key={item.id} item={item} upcoming/>)}</ol>
              {data.items.length>10&&<div className="birthday-remaining">
                <div className="birthday-list-divider"><span>Остальные дни рождения</span><span>{data.items.length-10}</span></div>
                <ol className="birthday-list birthday-list-scroll" start={11} tabIndex={0} aria-label="Остальные дни рождения, прокручиваемый список">
                  {data.items.slice(10).map((item)=><BirthdayListItem key={item.id} item={item} upcoming={false}/>)}</ol>
              </div>}
            </>:<div className="birthday-feedback birthday-empty"><FontAwesomeIcon icon={faCakeCandles} aria-hidden="true"/><strong>Нет доступных дат рождения</strong><p>Проверьте заполнение карточек сотрудников и права на личные сведения.</p></div>}
          </section></div>}
  </>;
}

export function BirthdayWorkspace(){return <EmployeeShell section="birthdays">{()=> <BirthdayContent/>}</EmployeeShell>;}
