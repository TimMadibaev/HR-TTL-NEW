import React from 'react';
import { Avatar } from '../data/Avatar.jsx';

const BD_MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export function BirthdayItem({ person = {}, daysLeft, upcoming = false, showAvatar = false }) {
  const parts = String(person.birthDate || '').split('.');
  const day = parseInt(parts[0], 10);
  const mon = BD_MONTHS[parseInt(parts[1], 10) - 1] || '';
  const when = daysLeft === 0 ? 'Сегодня' : daysLeft === 1 ? 'Завтра' : daysLeft !== undefined ? 'через ' + daysLeft + ' дн.' : '';
  return (
    <div className={'ttl-bday' + (daysLeft === 0 ? ' ttl-bday--today' : upcoming ? ' ttl-bday--upcoming' : '')}>
      <span className="ttl-bday__date" aria-hidden="true"><span className="ttl-bday__day">{day}</span><span className="ttl-bday__mon">{mon}</span></span>
      {showAvatar ? <Avatar name={person.name} src={person.photo} size={40} /> : null}
      <div className="ttl-bday__body">
        <div className="ttl-person__name">{person.name}</div>
        <div className="ttl-person__meta">{[person.position, person.birthDate].filter(Boolean).join(' · ')}</div>
      </div>
      {when ? <span className="ttl-bday__when">{daysLeft === 0 ? <i className="fa-solid fa-cake-candles" aria-hidden="true" style={{ marginRight: 6 }}></i> : null}{when}</span> : null}
    </div>
  );
}
