'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faAddressCard, faBriefcase, faIdBadge, faPhone, faUserShield } from '@fortawesome/free-solid-svg-icons';
import type { EmployeeDetail } from '@ttl-hr/contracts';
import { getHrReferenceCatalog } from '@/lib/hr-references';

type TabId='overview'|'work'|'contacts'|'personal'|'restricted';
const tabs:Array<{id:TabId;label:string;icon:typeof faAddressCard}>=[
  {id:'overview',label:'Обзор',icon:faAddressCard},
  {id:'work',label:'Работа',icon:faBriefcase},
  {id:'contacts',label:'Контакты',icon:faPhone},
  {id:'personal',label:'Личные сведения',icon:faIdBadge},
  {id:'restricted',label:'Ограниченный доступ',icon:faUserShield},
];

function formatDate(value:string|null):string {
  return value ? new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC'}).format(new Date(`${value}T00:00:00Z`)) : 'Не указана';
}
function text(value:string|null,empty='Не указано'):string{return value?.trim()||empty;}
function Detail({label,children}:{label:string;children:ReactNode}) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
function TabPanel({id,selected,children}:{id:TabId;selected:boolean;children:ReactNode}) {
  return <div className="employee-profile-panel" role="tabpanel" id={`employee-panel-${id}`}
    aria-labelledby={`employee-tab-${id}`} tabIndex={selected?0:-1} hidden={!selected}>{children}</div>;
}
function NoAccess({category}:{category:string}) {
  return <div className="employee-profile-no-access" role="note"><FontAwesomeIcon icon={faUserShield} aria-hidden="true" />
    <div><strong>Раздел ограничен</strong><p>У вашей учётной записи нет доступа к категории «{category}».</p></div></div>;
}

export function EmployeeProfileSections({record}:{record:EmployeeDetail}) {
  const [active,setActive]=useState<TabId>('overview');
  const [maritalLabels,setMaritalLabels]=useState<Record<string,string>>({});
  const [licenseLabels,setLicenseLabels]=useState<Record<string,string>>({});
  const [positionLabels,setPositionLabels]=useState<Record<string,string>>({});
  useEffect(()=>{void Promise.all([getHrReferenceCatalog('marital_status',true),getHrReferenceCatalog('driver_license_category',true),getHrReferenceCatalog('position',true)])
    .then(([marital,licenses,positions])=>{setMaritalLabels(Object.fromEntries(marital.items.map((item)=>[item.code,item.nameRu])));
      setLicenseLabels(Object.fromEntries(licenses.items.map((item)=>[item.code,item.nameRu])));
      setPositionLabels(Object.fromEntries(positions.items.filter((item)=>item.sourceNodeId).map((item)=>[item.sourceNodeId!,item.nameTg??''])));})
    .catch(()=>undefined);},[]);
  const buttons=useRef<Array<HTMLButtonElement|null>>([]);
  const primary=record.assignments.find((item)=>item.kind==='primary'&&item.status!=='cancelled');
  const organization=primary?.organizationPath?.join(' / ')||'Не указано';

  function keyDown(event:KeyboardEvent<HTMLDivElement>) {
    const current=tabs.findIndex((tab)=>tab.id===active);
    let next=current;
    if(event.key==='ArrowRight')next=(current+1)%tabs.length;
    else if(event.key==='ArrowLeft')next=(current-1+tabs.length)%tabs.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=tabs.length-1;
    else return;
    event.preventDefault();setActive(tabs[next]!.id);buttons.current[next]?.focus();
  }

  return <section className="employee-profile" aria-labelledby="employee-profile-heading">
    <div className="employee-profile-heading"><div><div className="section-eyebrow">ПРОФИЛЬ</div>
      <h2 id="employee-profile-heading">Сведения о сотруднике</h2></div>
      <p>Данные сгруппированы по назначению и уровню доступа.</p></div>
    <div className="employee-profile-tabs" role="tablist" aria-label="Разделы карточки" onKeyDown={keyDown}>
      {tabs.map((tab,index)=><button key={tab.id} ref={(node)=>{buttons.current[index]=node;}} type="button" role="tab"
        id={`employee-tab-${tab.id}`} aria-selected={active===tab.id} aria-controls={`employee-panel-${tab.id}`}
        tabIndex={active===tab.id?0:-1} onClick={()=>setActive(tab.id)}>
        <FontAwesomeIcon icon={tab.icon} aria-hidden="true" /><span>{tab.label}</span></button>)}
    </div>
    <TabPanel id="overview" selected={active==='overview'}><dl className="employee-profile-details">
        <Detail label="ФИО на русском">{record.employee.fullName}</Detail>
        <Detail label="ФИО на таджикском">{text(record.profile.fullNameTg)}</Detail>
        <Detail label="Подразделение">{organization}</Detail>
        <Detail label="Основная должность">{primary?.positionName||'Не назначена'}</Detail>
        <Detail label="Дата рождения">{record.visibility.personal?formatDate(record.employee.birthDate):'Нет доступа'}</Detail>
        <Detail label="Место рождения">{record.visibility.personal?text(record.profile.personal.birthPlace):'Нет доступа'}</Detail>
      </dl></TabPanel>
    <TabPanel id="work" selected={active==='work'}><dl className="employee-profile-details">
        <Detail label="Подразделение">{organization}</Detail>
        <Detail label="Должность на таджикском">{text(primary?.positionId?positionLabels[primary.positionId]||record.profile.work.positionNameTg:record.profile.work.positionNameTg)}</Detail>
        <Detail label="Рабочий город">{text(record.profile.work.city)}</Detail>
        <Detail label="Офис / кабинет">{text(record.profile.work.office)}</Detail>
        <Detail label="Служебный телефон">{text(record.profile.work.phoneOffice)}</Detail>
        <Detail label="Внутренний номер">{text(record.profile.work.phoneShort)}</Detail>
        <Detail label="Рабочая почта">{record.profile.work.email?<a href={`mailto:${record.profile.work.email}`}>{record.profile.work.email}</a>:'Не указана'}</Detail>
        <Detail label="Договор действует до">{formatDate(record.profile.work.contractUntil)}</Detail>
      </dl></TabPanel>
    <TabPanel id="contacts" selected={active==='contacts'}>{record.visibility.personal?<dl className="employee-profile-details">
        <Detail label="Мобильный телефон">{record.profile.personal.phoneMobile?<a href={`tel:${record.profile.personal.phoneMobile}`}>{record.profile.personal.phoneMobile}</a>:'Не указан'}</Detail>
        <Detail label="Дополнительный телефон">{record.profile.personal.phoneMobile2?<a href={`tel:${record.profile.personal.phoneMobile2}`}>{record.profile.personal.phoneMobile2}</a>:'Не указан'}</Detail>
        <Detail label="Telegram">{text(record.profile.personal.telegram)}</Detail>
      </dl>:<NoAccess category="Личные данные" />}</TabPanel>
    <TabPanel id="personal" selected={active==='personal'}>{record.visibility.personal?<dl className="employee-profile-details">
        <Detail label="Место рождения">{text(record.profile.personal.birthPlace)}</Detail>
        <Detail label="Адрес проживания">{text(record.profile.personal.address)}</Detail>
        <Detail label="Семейное положение">{record.profile.personal.maritalStatus
          ? maritalLabels[record.profile.personal.maritalStatus]??record.profile.personal.maritalStatus:'Не указано'}</Detail>
        <Detail label="Дети">{text(record.profile.personal.children)}</Detail>
      </dl>:<NoAccess category="Личные данные" />}</TabPanel>
    <TabPanel id="restricted" selected={active==='restricted'}>{record.visibility.sensitive?<dl className="employee-profile-details">
        <Detail label="ИНН">{text(record.employee.inn,'Не указан')}</Detail>
        <Detail label="Паспорт">{[record.employee.passportSeries,record.employee.passportNumber].filter(Boolean).join(' ')||'Не указан'}</Detail>
        <Detail label="СИН">{text(record.profile.restricted.sin,'Не указан')}</Detail>
        <Detail label="Воинская обязанность">{record.profile.restricted.militaryDuty===null?'Не указано':record.profile.restricted.militaryDuty?'Да':'Нет'}</Detail>
        <Detail label="Водительское удостоверение">{record.profile.restricted.driverLicense?licenseLabels[record.profile.restricted.driverLicense]??record.profile.restricted.driverLicense:'Не указано'}</Detail>
        <Detail label="Удостоверение выдано">{formatDate(record.profile.restricted.badgeIssueDate)}</Detail>
        <Detail label="Удостоверение действует до">{formatDate(record.profile.restricted.badgeValidUntil)}</Detail>
      </dl>:<NoAccess category="Данные ограниченного доступа" />}</TabPanel>
  </section>;
}
