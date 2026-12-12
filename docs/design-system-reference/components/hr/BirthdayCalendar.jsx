import React from 'react';

const CAL_MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const CAL_WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function CalendarDay({ day, outside = false, today = false, count = 0, selected = false, onClick }) {
  const cls = 'ttl-cal-day' + (outside ? ' ttl-cal-day--outside' : '') + (today ? ' ttl-cal-day--today' : '') + (count && !selected ? ' ttl-cal-day--has' : '');
  return (
    <button type="button" className={cls} aria-pressed={selected} aria-label={day + (count ? ', дней рождения: ' + count : '') + (today ? ', сегодня' : '')} onClick={onClick} disabled={outside} tabIndex={outside ? -1 : 0}>
      <span>{day}</span>
      <span className="ttl-cal-day__dots" aria-hidden="true">{Array.from({ length: Math.min(count, 3) }, (_, i) => <span key={i}></span>)}</span>
    </button>
  );
}

export function BirthdayCalendar({ year, month, counts = {}, selected, onSelect, today, onPrev, onNext }) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const dim = new Date(year, month + 1, 0).getDate();
  const prevDim = new Date(year, month, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push({ d: prevDim - offset + 1 + i, out: true });
  for (let d = 1; d <= dim; d++) cells.push({ d: d, out: false });
  while (cells.length % 7) cells.push({ d: cells.length - offset - dim + 1, out: true });
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label="Предыдущий месяц" title="Предыдущий месяц" onClick={onPrev}><i className="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
        <div style={{ fontWeight: 600, fontSize: 16, color: 'var(--text-default)' }} aria-live="polite">{CAL_MONTHS[month]} {year}</div>
        <button type="button" className="ttl-iconbtn ttl-iconbtn--ghost" aria-label="Следующий месяц" title="Следующий месяц" onClick={onNext}><i className="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      </div>
      <div className="ttl-cal" role="group" aria-label={'Дни рождения, ' + CAL_MONTHS[month] + ' ' + year}>
        {CAL_WD.map((w) => <div key={w} className="ttl-cal__wd" aria-hidden="true">{w}</div>)}
        {cells.map((c, i) => <CalendarDay key={i} day={c.d} outside={c.out} today={!c.out && today === c.d} count={c.out ? 0 : counts[c.d] || 0} selected={!c.out && selected === c.d} onClick={() => { if (onSelect) onSelect(selected === c.d ? null : c.d); }} />)}
      </div>
    </div>
  );
}
