'use client';
import { useState } from 'react';
import { hrOrganizationProfileSchema, type HrOrganizationProfile } from '@ttl-hr/contracts';
import { BRAND_CHANGED } from './organization-brand';

export function OrganizationLogoUpload({csrfToken,onUploaded}:{csrfToken:string;onUploaded:(profile:HrOrganizationProfile)=>void}){
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  return <div className="organization-logo-upload"><label>Загрузить логотип<input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={async event=>{
    const input=event.currentTarget;const file=input.files?.[0];if(!file)return;
    if(file.size>2097152){setError('Максимальный размер — 2 МБ');input.value='';return;}
    setBusy(true);setError('');
    try {const data=new FormData();data.append('file',file);const response=await fetch('/api/v1/hr-references/logo',{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':csrfToken},body:data});
      if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(typeof body.message==='string'?body.message:'Не удалось загрузить логотип');}
      onUploaded(hrOrganizationProfileSchema.parse(await response.json()));window.dispatchEvent(new Event(BRAND_CHANGED));
    }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить логотип');}finally{setBusy(false);input.value='';}
  }}/></label><p className="detail-muted">PNG или JPG, до 2 МБ. Логотип сохраняется после выбора файла. Для замены выберите другое изображение.</p>{busy&&<p role="status">Загружаем логотип…</p>}{error&&<p role="alert" className="form-error">{error}</p>}</div>;
}
