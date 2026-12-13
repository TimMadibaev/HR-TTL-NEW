'use client';
/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBuilding, faUpload } from '@fortawesome/free-solid-svg-icons';
import { hrOrganizationProfileSchema, type HrOrganizationProfile } from '@ttl-hr/contracts';
import { BRAND_CHANGED } from './organization-brand';

export function OrganizationLogoUpload({csrfToken,profile,onUploaded}:{csrfToken:string;profile:HrOrganizationProfile;onUploaded:(profile:HrOrganizationProfile)=>void}){
  const inputRef=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  return <div className="organization-logo-upload">
    <div className="dictionary-logo-preview">{profile.logoUrl?<img src={profile.logoUrl} alt={profile.logoAlt??'Логотип организации'} />:<div><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /><span>Логотип ещё не загружен</span></div>}</div>
    <div className="organization-logo-controls"><h3>Логотип организации</h3>
    <button className="primary-button" type="button" disabled={busy} onClick={()=>inputRef.current?.click()} aria-label={profile.logoUrl?'Заменить логотип организации':'Загрузить логотип организации'} aria-describedby="logo-upload-help"><FontAwesomeIcon icon={faUpload} aria-hidden="true" />{busy?'Загружаем…':profile.logoUrl?'Заменить':'Загрузить'}</button>
    <input ref={inputRef} type="file" hidden aria-label="Файл логотипа" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" disabled={busy} onChange={async event=>{
    const input=event.currentTarget;const file=input.files?.[0];if(!file)return;
    if(file.size>2097152){setError('Максимальный размер — 2 МБ');input.value='';return;}
    setBusy(true);setError('');
    try {const data=new FormData();data.append('file',file);const response=await fetch('/api/v1/hr-references/logo',{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':csrfToken},body:data});
      if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(typeof body.message==='string'?body.message:'Не удалось загрузить логотип');}
      onUploaded(hrOrganizationProfileSchema.parse(await response.json()));window.dispatchEvent(new Event(BRAND_CHANGED));
    }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить логотип');}finally{setBusy(false);input.value='';}
  }}/><p className="detail-muted" id="logo-upload-help">PNG, JPG или SVG · до 2 МБ. Сохранится сразу после загрузки.</p>{busy&&<p role="status">Проверяем и загружаем логотип…</p>}{error&&<p role="alert" className="form-error">{error}</p>}</div></div>;
}
