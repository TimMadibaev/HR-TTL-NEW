'use client';

import { useEffect,useState,type FormEvent } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBriefcase,faCircleExclamation,faFloppyDisk,faPenToSquare,faXmark } from '@fortawesome/free-solid-svg-icons';
import { findInitialPositionMapping,type AuthSession,type EmployeeDetail,type UpdateEmployeeProfileRequest } from '@ttl-hr/contracts';
import { createAssignPrimaryDraft,createTransferPrimaryDraft,updateEmployeeProfile } from '@/lib/employees';
import { organizationDepartments,type OrganizationPositionOption } from '@/lib/hr-reference-data';
import { getHrReferenceCatalog } from '@/lib/hr-references';

const value=(input:FormDataEntryValue|null):string|null=>{
  const text=typeof input==='string'?input.trim():'';return text||null;
};

type PrimaryAppointment=EmployeeDetail['assignments'][number];

export function EmployeeProfileEditor({record,session,onSaved,canCreateDraft,positions,positionsError,primary,
  hasPlannedPrimary,onDraftCreated}:{record:EmployeeDetail;session:AuthSession;
  onSaved:(record:EmployeeDetail)=>void;canCreateDraft:boolean;positions:OrganizationPositionOption[];
  positionsError:string|null;primary:PrimaryAppointment|null;hasPlannedPrimary:boolean;
  onDraftCreated:(draft:{id:string;label:string})=>void}) {
  const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);
  const [assignmentDepartment,setAssignmentDepartment]=useState('');
  const [assignmentPosition,setAssignmentPosition]=useState('');
  const [assignmentFte,setAssignmentFte]=useState(primary?String(primary.fte):'1');
  const [assignmentDate,setAssignmentDate]=useState('');
  const [assignmentBasis,setAssignmentBasis]=useState('');
  const [referenceCities,setReferenceCities]=useState<string[]>([]);
  const [referenceOffices,setReferenceOffices]=useState<string[]>([]);
  const [referenceMarital,setReferenceMarital]=useState<{code:string;name:string;isActive:boolean}[]>([]);
  const [referenceLicenses,setReferenceLicenses]=useState<{code:string;name:string;isActive:boolean}[]>([]);
  const [referenceError,setReferenceError]=useState<string|null>(null);
  useEffect(()=>{void Promise.all([getHrReferenceCatalog('city'),getHrReferenceCatalog('office'),getHrReferenceCatalog('marital_status',true),getHrReferenceCatalog('driver_license_category',true)]).then(([cities,offices,marital,licenses])=>{setReferenceCities(cities.items.map((item)=>item.nameRu));setReferenceOffices(offices.items.map((item)=>item.nameRu));setReferenceMarital(marital.items.map((item)=>({code:item.code,name:item.nameRu,isActive:item.isActive})));setReferenceLicenses(licenses.items.map((item)=>({code:item.code,name:item.nameRu,isActive:item.isActive})));setReferenceError(null);}).catch(()=>setReferenceError('Не удалось загрузить справочники HR. Обновите страницу перед сохранением карточки.'));},[]);
  const departments=organizationDepartments(positions);
  const legacySuggestion=findInitialPositionMapping(record.legacyIncomplete?.departmentName,
    record.legacyIncomplete?.positionName);
  const suggestedPosition=legacySuggestion
    ?positions.find((item)=>item.id===legacySuggestion.targetPositionId):undefined;
  const cityOptions=record.profile.work.city&&!referenceCities.includes(record.profile.work.city)?[record.profile.work.city,...referenceCities]:referenceCities;
  const officeOptions=record.profile.work.office&&!referenceOffices.includes(record.profile.work.office)?[record.profile.work.office,...referenceOffices]:referenceOffices;
  const licenseOptions=referenceLicenses.filter((item)=>item.isActive||item.code===record.profile.restricted.driverLicense);
  if(record.profile.restricted.driverLicense&&!licenseOptions.some((item)=>item.code===record.profile.restricted.driverLicense))licenseOptions.unshift({code:record.profile.restricted.driverLicense,name:record.profile.restricted.driverLicense,isActive:false});
  const maritalOptions=referenceMarital.filter((item)=>item.isActive||item.code===record.profile.personal.maritalStatus);
  if(record.profile.personal.maritalStatus&&!maritalOptions.some((item)=>item.code===record.profile.personal.maritalStatus))maritalOptions.unshift({code:record.profile.personal.maritalStatus,name:record.profile.personal.maritalStatus,isActive:false});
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
      middleNameTg:value(data.get('middleNameTg')),positionNameTg:record.profile.work.positionNameTg,
      phoneOffice:value(data.get('phoneOffice')),phoneShort:value(data.get('phoneShort')),
      workEmail:value(data.get('workEmail')),workCity:value(data.get('workCity')),
      workOffice:value(data.get('workOffice')),contractUntil:value(data.get('contractUntil')),
      ...(record.visibility.personal?{personal:{birthPlace:value(data.get('birthPlace')),
        phoneMobile:value(data.get('phoneMobile')),phoneMobile2:value(data.get('phoneMobile2')),
        telegram:value(data.get('telegram')),address:value(data.get('address')),
        maritalStatus:value(data.get('maritalStatus')),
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
  async function submitAssignment(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy||!assignmentPosition)return;setBusy(true);setError(null);
    try {
      const input={positionId:assignmentPosition,fte:Number(assignmentFte),effectiveDate:assignmentDate,
        basis:assignmentBasis.trim()};
      const result=primary
        ?await createTransferPrimaryDraft(record.employee.id,primary.id,input,session.csrfToken)
        :await createAssignPrimaryDraft(record.employee.id,input,session.csrfToken);
      onDraftCreated({id:result.draftId,label:primary?'Проект перевода создан.':'Проект назначения должности создан.'});
      setOpen(false);
    } catch(cause) {setError(cause instanceof Error?cause.message:'Не удалось создать кадровый проект.');}
    finally {setBusy(false);}
  }
  function changeOpen(next:boolean) {
    if(busy)return;setOpen(next);setError(null);
    if(next){
      const current=primary?positions.find((item)=>item.id===primary.positionId):undefined;
      setAssignmentDepartment(current?.departmentId??suggestedPosition?.departmentId??'');
      setAssignmentPosition(primary?'':suggestedPosition?.id??'');
      setAssignmentFte(primary?String(primary.fte):'1');
      setAssignmentDate(primary?'':record.legacyIncomplete?.hireDate??'');
      setAssignmentBasis(primary||!suggestedPosition?'':'Перенос сведений из старой кадровой системы');
    }
  }
  return <Dialog.Root open={open} onOpenChange={changeOpen}>
    <Dialog.Trigger asChild><button className="primary-button" type="button"><FontAwesomeIcon icon={faPenToSquare}
      aria-hidden="true"/> Редактировать</button></Dialog.Trigger>
    <Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content
      className="employee-editor-dialog" aria-describedby="employee-editor-description">
      <div className="employee-editor-head"><div><div className="section-eyebrow">РЕДАКТИРОВАНИЕ</div>
        <Dialog.Title>Сведения о сотруднике</Dialog.Title><Dialog.Description id="employee-editor-description">
          Измените доступные сведения. Должности, ставки и кадровые статусы оформляются отдельным проектом согласования.
        </Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" disabled={busy}
          aria-label="Закрыть"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
      {error&&<div className="form-error employee-editor-global-error" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true"/> {error}</div>}
      {referenceError&&<div className="form-error employee-editor-global-error" role="alert">{referenceError}</div>}
      {canCreateDraft&&<form className="employee-editor-form employee-assignment-editor" onSubmit={(event)=>void submitAssignment(event)}>
        <fieldset><legend><FontAwesomeIcon icon={faBriefcase} aria-hidden="true"/> Должность и подразделение</legend>
          {hasPlannedPrimary&&!primary?<p className="field-hint">Основная должность уже указана в открытом кадровом проекте. Сначала завершите его согласование.</p>
            :<><p className="field-hint">{primary?'Текущая должность сохранится до утверждения перевода генеральным директором.':'Назначение появится в карточке после утверждения генеральным директором.'}</p>
              {!primary&&suggestedPosition&&<div className="assignment-suggestion" role="note">
                <strong>Предложение по данным старой системы</strong>
                <span>Исходно: {record.legacyIncomplete?.departmentName} · {record.legacyIncomplete?.positionName}</span>
                <span>В утверждённой структуре: {suggestedPosition.departmentName} · {suggestedPosition.name}</span>
                <small>Значения уже выбраны ниже. Проверьте их перед созданием проекта назначения.</small>
              </div>}
              {!primary&&record.legacyIncomplete?.positionName&&!suggestedPosition&&<div className="assignment-suggestion is-manual" role="note">
                <strong>Нужно выбрать вручную</strong>
                <span>{record.legacyIncomplete.departmentName??'Подразделение не указано'} · {record.legacyIncomplete.positionName}</span>
                <small>Однозначное соответствие в утверждённой структуре не найдено.</small>
              </div>}
              <div className="employee-editor-grid">
                <label>Подразделение<select required value={assignmentDepartment} onChange={(event)=>{setAssignmentDepartment(event.target.value);setAssignmentPosition('');}}><option value="">Выберите подразделение</option>{departments.map((department)=><option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
                <label>Должность<select required disabled={!assignmentDepartment} value={assignmentPosition} onChange={(event)=>setAssignmentPosition(event.target.value)}><option value="">{assignmentDepartment?'Выберите должность':'Сначала выберите подразделение'}</option>{positions.filter((item)=>item.departmentId===assignmentDepartment&&item.id!==primary?.positionId).map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Ставка<input required type="number" min="0.01" max="1" step="0.01" value={assignmentFte} onChange={(event)=>setAssignmentFte(event.target.value)}/></label>
                <label>Дата вступления в силу<input required type="date" value={assignmentDate} onChange={(event)=>setAssignmentDate(event.target.value)}/></label>
                <label className="employee-editor-wide">Основание<textarea required minLength={3} maxLength={2000} rows={2} value={assignmentBasis} onChange={(event)=>setAssignmentBasis(event.target.value)}/></label>
              </div>{positionsError&&<p className="form-error" role="alert">{positionsError}</p>}
              <div className="employee-editor-inline-actions"><button className="secondary-button" type="submit" disabled={busy||Boolean(positionsError)||!positions.length}><FontAwesomeIcon icon={faBriefcase} aria-hidden="true"/> {busy?'Сохраняем…':primary?'Создать проект перевода':'Создать проект назначения'}</button></div></>}
        </fieldset>
      </form>}
      <form className="employee-editor-form" onSubmit={(event)=>void submit(event)}>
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
          <label>Служебный телефон<input name="phoneOffice" maxLength={100} defaultValue={record.profile.work.phoneOffice??''}/></label>
          <label>Внутренний номер<input name="phoneShort" maxLength={50} defaultValue={record.profile.work.phoneShort??''}/></label>
          <label>Рабочая почта<input name="workEmail" type="email" maxLength={254} defaultValue={record.profile.work.email??''}/></label>
          <label>Рабочий город<select key={referenceCities.join('|')} name="workCity" defaultValue={record.profile.work.city??''}><option value="">Не указан</option>{cityOptions.map((city)=><option key={city} value={city}>{city}</option>)}</select></label>
          <label>Офис<select key={referenceOffices.join('|')} name="workOffice" defaultValue={record.profile.work.office??''}><option value="">Не указан</option>{officeOptions.map((office)=><option key={office} value={office}>{office}</option>)}</select></label>
          <label>Договор действует до<input name="contractUntil" type="date" defaultValue={record.profile.work.contractUntil??''}/></label>
        </div></fieldset>
        {record.visibility.personal&&<fieldset><legend>Личные сведения</legend><div className="employee-editor-grid">
          <label>Место рождения<input name="birthPlace" maxLength={500} defaultValue={record.profile.personal.birthPlace??''}/></label>
          <label>Мобильный телефон<input name="phoneMobile" maxLength={100} defaultValue={record.profile.personal.phoneMobile??''}/></label>
          <label>Дополнительный телефон<input name="phoneMobile2" maxLength={100} defaultValue={record.profile.personal.phoneMobile2??''}/></label>
          <label>Telegram<input name="telegram" maxLength={100} defaultValue={record.profile.personal.telegram??''}/></label>
          <label className="employee-editor-wide">Адрес<textarea name="address" maxLength={1000} rows={2} defaultValue={record.profile.personal.address??''}/></label>
          <label>Семейное положение<select key={maritalOptions.map((item)=>item.code).join('|')} name="maritalStatus" defaultValue={record.profile.personal.maritalStatus??''}><option value="">Не указано</option>{maritalOptions.map((option)=><option key={option.code} value={option.code}>{option.name}</option>)}</select></label>
          <label>Дети<input name="children" maxLength={1000} defaultValue={record.profile.personal.children??''}/></label>
        </div></fieldset>}
        {record.visibility.sensitive&&<fieldset><legend>Ограниченный доступ</legend><div className="employee-editor-grid">
          <label>ИНН<input name="inn" maxLength={32} defaultValue={record.employee.inn??''}/></label>
          <label>Серия паспорта<input name="passportSeries" maxLength={32} defaultValue={record.employee.passportSeries??''}/></label>
          <label>Номер паспорта<input name="passportNumber" maxLength={32} defaultValue={record.employee.passportNumber??''}/></label>
          <label>СИН<input name="sin" maxLength={100} defaultValue={record.profile.restricted.sin??''}/></label>
          <label>Воинская обязанность<select name="militaryDuty" defaultValue={record.profile.restricted.militaryDuty===null?'':String(record.profile.restricted.militaryDuty)}><option value="">Не указано</option><option value="true">Да</option><option value="false">Нет</option></select></label>
          <label>Категория водительских прав<select key={licenseOptions.map((item)=>item.code).join('|')} name="driverLicense" defaultValue={record.profile.restricted.driverLicense??''}><option value="">Нет / не указано</option>{licenseOptions.map((item)=><option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
          <label>Удостоверение выдано<input name="badgeIssueDate" type="date" defaultValue={record.profile.restricted.badgeIssueDate??''}/></label>
          <label>Удостоверение действует до<input name="badgeValidUntil" type="date" defaultValue={record.profile.restricted.badgeValidUntil??''}/></label>
        </div></fieldset>}
        <label className="employee-editor-reason">Основание изменения<textarea name="reason" required minLength={3} maxLength={500} rows={3}/><small>Например: заявление сотрудника, сверка документов или исправление ошибки.</small></label>
        <div className="employee-editor-actions"><Dialog.Close asChild><button className="secondary-button" type="button" disabled={busy}>Отмена</button></Dialog.Close><button className="primary-button" type="submit" disabled={busy||Boolean(referenceError)}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true"/> {busy?'Сохраняем…':'Сохранить изменения'}</button></div>
      </form>
    </Dialog.Content></ReducedMotionConfig></Dialog.Portal>
  </Dialog.Root>;
}
