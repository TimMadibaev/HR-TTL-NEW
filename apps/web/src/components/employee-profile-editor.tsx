'use client';

import { useState,type FormEvent } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCircleExclamation,faFloppyDisk,faPenToSquare,faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,EmployeeDetail,UpdateEmployeeProfileRequest } from '@ttl-hr/contracts';
import { updateEmployeeProfile } from '@/lib/employees';
import { driverLicenseCategories,workOffices } from '@/lib/hr-reference-data';

const value=(input:FormDataEntryValue|null):string|null=>{
  const text=typeof input==='string'?input.trim():'';return text||null;
};

export function EmployeeProfileEditor({record,session,onSaved}:{record:EmployeeDetail;session:AuthSession;
  onSaved:(record:EmployeeDetail)=>void}) {
  const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  const officeOptions=record.profile.work.office&&!workOffices.includes(record.profile.work.office as typeof workOffices[number])
    ?[record.profile.work.office,...workOffices]:[...workOffices];
  const licenseOptions=record.profile.restricted.driverLicense&&!driverLicenseCategories.includes(record.profile.restricted.driverLicense as typeof driverLicenseCategories[number])
    ?[record.profile.restricted.driverLicense,...driverLicenseCategories]:[...driverLicenseCategories];
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy)return;const data=new FormData(event.currentTarget);setBusy(true);setError(null);
    const request:UpdateEmployeeProfileRequest={reason:String(data.get('reason')??'').trim(),employee:{
      lastName:String(data.get('lastName')??'').trim(),firstName:String(data.get('firstName')??'').trim(),
      middleName:value(data.get('middleName')),
      ...(record.visibility.personal&&String(data.get('birthDate')??'')?{birthDate:String(data.get('birthDate'))}:{}),
      ...(record.visibility.sensitive?{inn:value(data.get('inn')),passportSeries:value(data.get('passportSeries')),
        passportNumber:value(data.get('passportNumber'))}:{}),
    },profile:{
      lastNameTg:value(data.get('lastNameTg')),firstNameTg:value(data.get('firstNameTg')),
      middleNameTg:value(data.get('middleNameTg')),positionNameTg:value(data.get('positionNameTg')),
      phoneOffice:value(data.get('phoneOffice')),phoneShort:value(data.get('phoneShort')),
      workEmail:value(data.get('workEmail')),workCity:value(data.get('workCity')),
      workOffice:value(data.get('workOffice')),contractUntil:value(data.get('contractUntil')),
      ...(record.visibility.personal?{personal:{birthPlace:value(data.get('birthPlace')),
        phoneMobile:value(data.get('phoneMobile')),phoneMobile2:value(data.get('phoneMobile2')),
        telegram:value(data.get('telegram')),address:value(data.get('address')),
        maritalStatus:value(data.get('maritalStatus')) as 'single'|'married'|'divorced'|'widowed'|null,
        children:value(data.get('children'))}}:{}),
      ...(record.visibility.sensitive?{restricted:{sin:value(data.get('sin')),
        militaryDuty:data.get('militaryDuty')===''?null:data.get('militaryDuty')==='true',
        driverLicense:value(data.get('driverLicense')),badgeIssueDate:value(data.get('badgeIssueDate')),
        badgeValidUntil:value(data.get('badgeValidUntil'))}}:{}),
    }};
    try {const saved=await updateEmployeeProfile(record.employee.id,request,session.csrfToken);
      onSaved(saved);setOpen(false);
    } catch(cause) {setError(cause instanceof Error?cause.message:'Не удалось сохранить карточку.');}
    finally {setBusy(false);}
  }
  return <Dialog.Root open={open} onOpenChange={(next)=>{if(!busy){setOpen(next);setError(null);}}}>
    <Dialog.Trigger asChild><button className="primary-button" type="button"><FontAwesomeIcon icon={faPenToSquare}
      aria-hidden="true"/> Редактировать</button></Dialog.Trigger>
    <Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content
      className="employee-editor-dialog" aria-describedby="employee-editor-description">
      <div className="employee-editor-head"><div><div className="section-eyebrow">РЕДАКТИРОВАНИЕ</div>
        <Dialog.Title>Сведения о сотруднике</Dialog.Title><Dialog.Description id="employee-editor-description">
          Измените доступные сведения. Должности, ставки и кадровые статусы оформляются отдельным проектом согласования.
        </Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" disabled={busy}
          aria-label="Закрыть"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
      <form className="employee-editor-form" onSubmit={(event)=>void submit(event)}>
        {error&&<div className="form-error" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true"/> {error}</div>}
        <fieldset><legend>Основные сведения</legend><div className="employee-editor-grid">
          <label>Фамилия<input name="lastName" required maxLength={120} defaultValue={record.employee.lastName}/></label>
          <label>Имя<input name="firstName" required maxLength={120} defaultValue={record.employee.firstName}/></label>
          <label>Отчество<input name="middleName" maxLength={120} defaultValue={record.employee.middleName??''}/></label>
          {record.visibility.personal&&<label>Дата рождения<input name="birthDate" type="date"
            required={record.employee.status!=='incomplete'} defaultValue={record.employee.birthDate??''}/></label>}
        </div></fieldset>
        <fieldset><legend>Рабочие сведения</legend><div className="employee-editor-grid">
          <label>Фамилия на таджикском<input name="lastNameTg" maxLength={120} defaultValue={record.profile.nameTg.lastName??''}/></label>
          <label>Имя на таджикском<input name="firstNameTg" maxLength={120} defaultValue={record.profile.nameTg.firstName??''}/></label>
          <label>Отчество на таджикском<input name="middleNameTg" maxLength={120} defaultValue={record.profile.nameTg.middleName??''}/></label>
          <label>Должность на таджикском<input name="positionNameTg" maxLength={200} defaultValue={record.profile.work.positionNameTg??''}/></label>
          <label>Служебный телефон<input name="phoneOffice" maxLength={100} defaultValue={record.profile.work.phoneOffice??''}/></label>
          <label>Внутренний номер<input name="phoneShort" maxLength={50} defaultValue={record.profile.work.phoneShort??''}/></label>
          <label>Рабочая почта<input name="workEmail" type="email" maxLength={254} defaultValue={record.profile.work.email??''}/></label>
          <label>Рабочий город<input name="workCity" maxLength={160} defaultValue={record.profile.work.city??''}/></label>
          <label>Офис<select name="workOffice" defaultValue={record.profile.work.office??''}><option value="">Не указан</option>{officeOptions.map((office)=><option key={office} value={office}>{office}</option>)}</select></label>
          <label>Договор действует до<input name="contractUntil" type="date" defaultValue={record.profile.work.contractUntil??''}/></label>
        </div></fieldset>
        {record.visibility.personal&&<fieldset><legend>Личные сведения</legend><div className="employee-editor-grid">
          <label>Место рождения<input name="birthPlace" maxLength={500} defaultValue={record.profile.personal.birthPlace??''}/></label>
          <label>Мобильный телефон<input name="phoneMobile" maxLength={100} defaultValue={record.profile.personal.phoneMobile??''}/></label>
          <label>Дополнительный телефон<input name="phoneMobile2" maxLength={100} defaultValue={record.profile.personal.phoneMobile2??''}/></label>
          <label>Telegram<input name="telegram" maxLength={100} defaultValue={record.profile.personal.telegram??''}/></label>
          <label className="employee-editor-wide">Адрес<textarea name="address" maxLength={1000} rows={2} defaultValue={record.profile.personal.address??''}/></label>
          <label>Семейное положение<select name="maritalStatus" defaultValue={record.profile.personal.maritalStatus??''}><option value="">Не указано</option><option value="single">Не состоит в браке</option><option value="married">Состоит в браке</option><option value="divorced">Разведён(а)</option><option value="widowed">Вдовец / вдова</option></select></label>
          <label>Дети<input name="children" maxLength={1000} defaultValue={record.profile.personal.children??''}/></label>
        </div></fieldset>}
        {record.visibility.sensitive&&<fieldset><legend>Ограниченный доступ</legend><div className="employee-editor-grid">
          <label>ИНН<input name="inn" maxLength={32} defaultValue={record.employee.inn??''}/></label>
          <label>Серия паспорта<input name="passportSeries" maxLength={32} defaultValue={record.employee.passportSeries??''}/></label>
          <label>Номер паспорта<input name="passportNumber" maxLength={32} defaultValue={record.employee.passportNumber??''}/></label>
          <label>СИН<input name="sin" maxLength={100} defaultValue={record.profile.restricted.sin??''}/></label>
          <label>Воинская обязанность<select name="militaryDuty" defaultValue={record.profile.restricted.militaryDuty===null?'':String(record.profile.restricted.militaryDuty)}><option value="">Не указано</option><option value="true">Да</option><option value="false">Нет</option></select></label>
          <label>Категория водительских прав<select name="driverLicense" defaultValue={record.profile.restricted.driverLicense??''}><option value="">Нет / не указано</option>{licenseOptions.map((category)=><option key={category} value={category}>{category}</option>)}</select></label>
          <label>Удостоверение выдано<input name="badgeIssueDate" type="date" defaultValue={record.profile.restricted.badgeIssueDate??''}/></label>
          <label>Удостоверение действует до<input name="badgeValidUntil" type="date" defaultValue={record.profile.restricted.badgeValidUntil??''}/></label>
        </div></fieldset>}
        <label className="employee-editor-reason">Основание изменения<textarea name="reason" required minLength={3} maxLength={500} rows={3}/><small>Например: заявление сотрудника, сверка документов или исправление ошибки.</small></label>
        <div className="employee-editor-actions"><Dialog.Close asChild><button className="secondary-button" type="button" disabled={busy}>Отмена</button></Dialog.Close><button className="primary-button" type="submit" disabled={busy}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true"/> {busy?'Сохраняем…':'Сохранить изменения'}</button></div>
      </form>
    </Dialog.Content></ReducedMotionConfig></Dialog.Portal>
  </Dialog.Root>;
}
