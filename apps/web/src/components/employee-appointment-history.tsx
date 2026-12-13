'use client';

import { useState, type FormEvent } from 'react';
import { AutoHeight } from '@animate-ui/react/primitives/effects/auto-height';
import { Button } from '@animate-ui/react/primitives/buttons/button';
import { blur, ReducedMotionConfig, transition as motionTransition, useTempoTransition } from '@animate-ui/react/utils/motion';
import { AnimatePresence, motion } from 'motion/react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBriefcase, faCalendarDay, faClockRotateLeft } from '@fortawesome/free-solid-svg-icons';
import { ApiError } from '@/lib/api';
import { getAppointmentHistory, type AppointmentHistory } from '@/lib/employees';

function todayInDushanbe():string {
  return new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Dushanbe',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(new Date());
}

function formatDate(value:string):string {
  const [year,month,day]=value.split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'})
    .format(new Date(Date.UTC(year,month-1,day)));
}

function Result({history}:{history:AppointmentHistory}) {
  const swap=useTempoTransition(motionTransition.swap);
  return <AutoHeight deps={[history.asOf,history.items.length]} className="appointment-history-auto-height">
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={history.asOf} className="appointment-history-result"
        initial={{opacity:0,filter:blur.icon}}
        animate={{opacity:1,filter:'blur(0px)',transition:swap}}
        exit={{opacity:0,filter:blur.icon,transition:swap}}>
        <div className="appointment-history-summary" aria-label="Итог на выбранную дату">
          <span><strong>{history.totalFte.toLocaleString('ru-RU')}</strong> ставки</span>
          <span><strong>{history.primaryCount}</strong> основная</span>
          <span><strong>{history.secondaryCount}</strong> совмещений</span>
        </div>
        {history.items.length===0 ? <div className="appointment-history-empty">
          <FontAwesomeIcon icon={faCalendarDay} aria-hidden="true" />
          <div><strong>Назначений на эту дату нет</strong><p>Выберите другую дату, чтобы проверить кадровую историю.</p></div>
        </div> : <ul className="appointment-history-list">
          {history.items.map((item)=><li key={item.id}>
            <span className="appointment-history-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span>
            <div><strong>{item.positionName}</strong>
              <span>{item.kind==='primary'?'Основная должность':'Совмещение'} · {item.fte.toLocaleString('ru-RU')} ставки</span>
              <small>С {formatDate(item.effectiveFrom)}{item.effectiveTo?` по ${formatDate(item.effectiveTo)}`:' по настоящее время'}</small>
            </div>
          </li>)}
        </ul>}
      </motion.div>
    </AnimatePresence>
  </AutoHeight>;
}

export function EmployeeAppointmentHistory({employeeId}:{employeeId:string}) {
  const [date,setDate]=useState(todayInDushanbe);
  const [history,setHistory]=useState<AppointmentHistory|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState<string|null>(null);

  async function load(selectedDate:string):Promise<void> {
    setLoading(true);setError(null);
    try {setHistory(await getAppointmentHistory(employeeId,selectedDate));}
    catch(cause) {setError(cause instanceof ApiError ? cause.message : 'Не удалось загрузить историю назначений.');}
    finally {setLoading(false);}
  }

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date || loading) return;
    void load(date);
  }

  return <section className="employee-info-panel appointment-history-panel" aria-labelledby="appointment-history-heading">
    <div className="appointment-history-heading">
      <span className="appointment-history-title-icon"><FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true" /></span>
      <div><div className="section-eyebrow">КАДРОВАЯ ИСТОРИЯ</div><h2 id="appointment-history-heading">Состояние назначений на дату</h2>
        <p>Показывает основную должность, совмещения и суммарную ставку, действовавшие в выбранный день.</p></div>
    </div>
    <form className="appointment-history-form" onSubmit={submit}>
      <label htmlFor="appointment-history-date">Дата состояния
        <input id="appointment-history-date" type="date" required value={date}
          onChange={(event)=>setDate(event.target.value)} />
      </label>
      <Button className="primary-button" type="submit" disabled={loading || !date}>
        <FontAwesomeIcon icon={faCalendarDay} aria-hidden="true" /> {loading?'Загружаем…':'Показать'}
      </Button>
    </form>
    <div className="appointment-history-live" aria-live="polite" aria-busy={loading}>
      {error ? <p className="form-error" role="alert">{error}</p>
        : history ? <ReducedMotionConfig><Result history={history} /></ReducedMotionConfig>
          : <p className="detail-muted">Выберите дату и нажмите «Показать».</p>}
    </div>
  </section>;
}
