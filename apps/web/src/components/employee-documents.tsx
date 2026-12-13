'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowDown, faFileArrowUp, faFileCircleExclamation, faFolderClosed, faBoxArchive, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession } from '@ttl-hr/contracts';
import { archiveDocument, downloadDocument, getDocuments, uploadDocument, type EmployeeDocument } from '@/lib/documents';

const types:Record<EmployeeDocument['documentType'],string>={contract:'Договор',order:'Приказ',identity:'Удостоверение личности',photo:'Фотография',other:'Другой документ'};
const statuses:Record<EmployeeDocument['status'],string>={pending:'Ожидает проверки',clean:'Проверен',infected:'Заблокирован антивирусом',error:'Проверка недоступна',archived:'В архиве'};
const allowed=['application/pdf','image/jpeg','image/png'];
const date=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'Asia/Dushanbe'}).format(new Date(value));

export function EmployeeDocuments({employeeId,session,visible,canWrite,onPhotoChanged}:{employeeId:string;
  session:AuthSession;visible:boolean;canWrite:boolean;onPhotoChanged:()=>void}) {
  const [items,setItems]=useState<EmployeeDocument[]|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [type,setType]=useState<EmployeeDocument['documentType']>('order');
  const [expiresOn,setExpiresOn]=useState('');
  const [archiving,setArchiving]=useState<string|null>(null);
  const [archiveReason,setArchiveReason]=useState('');
  const [refresh,setRefresh]=useState(0);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if (!visible) return;
    let active=true;
    getDocuments(employeeId).then((value)=>{if(active){setItems(value);setError(null);}})
      .catch((cause:unknown)=>{if(active)setError(cause instanceof Error ? cause.message : 'Документы не загрузились.');});
    return ()=>{active=false;};
  },[employeeId,visible,refresh]);
  useEffect(()=>{
    if (!visible || !items?.some((item)=>item.status==='pending' || item.status==='error' && item.scanAttempts<3)) return;
    const timer=window.setInterval(()=>setRefresh((value)=>value+1),30_000);
    return ()=>window.clearInterval(timer);
  },[items,visible]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if (!file || busy) return;
    setError(null);setNotice(null);
    const photo=type==='photo';
    if (!allowed.includes(file.type) || photo&&file.type==='application/pdf' || file.size===0 ||
      file.size>(photo?5:20)*1024*1024) {
      setError(photo?'Выберите фотографию JPG или PNG размером не более 5 МБ.':
        'Выберите PDF, JPG или PNG размером не более 20 МБ.');return;
    }
    setBusy(true);
    try {
      const saved=await uploadDocument(employeeId,file,type,expiresOn,session.csrfToken);
      setItems((previous)=>[saved,...(previous ?? [])]);setFile(null);setExpiresOn('');
      if(input.current) input.current.value='';
      setNotice(saved.status==='clean' ? 'Документ проверен и доступен для скачивания.' :
        saved.status==='infected' ? 'Антивирус заблокировал файл. Он не доступен для скачивания.' :
        'Файл сохранён в карантине. Проверка недоступна; скачивание закрыто.');
      if(photo&&saved.status==='clean')onPhotoChanged();
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Не удалось загрузить документ.'); }
    finally { setBusy(false); }
  }
  async function download(item:EmployeeDocument) {
    setError(null);
    try { await downloadDocument(employeeId,item); }
    catch(cause) { setError(cause instanceof Error ? cause.message : 'Не удалось скачать документ.'); }
  }
  async function archive(event:FormEvent<HTMLFormElement>,item:EmployeeDocument) {
    event.preventDefault();if(busy)return;
    setBusy(true);setError(null);setNotice(null);
    try {
      const saved=await archiveDocument(employeeId,item.id,archiveReason.trim(),session.csrfToken);
      setItems((previous)=>previous?.map((row)=>row.id===saved.id ? saved : row) ?? null);
      setArchiving(null);setArchiveReason('');setNotice('Документ перемещён в архив.');
    } catch(cause) { setError(cause instanceof Error ? cause.message : 'Не удалось архивировать документ.'); }
    finally { setBusy(false); }
  }

  return <section className="employee-info-panel documents-panel" aria-labelledby="documents-heading">
    <div className="documents-heading"><div><div className="section-eyebrow">ЗАКРЫТЫЙ РАЗДЕЛ</div><h2 id="documents-heading">Документы</h2><p>Файлы проходят антивирусную проверку до скачивания.</p></div><div className="documents-heading-actions">{visible && <button type="button" className="icon-button" aria-label="Обновить список документов" title="Обновить список документов" onClick={()=>setRefresh((value)=>value+1)}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /></button>}<FontAwesomeIcon icon={faFolderClosed} aria-hidden="true" /></div></div>
    {!visible ? <p className="detail-muted">Нет доступа к документам сотрудника.</p> : <>
      {error && <div className="form-error" role="alert"><FontAwesomeIcon icon={faFileCircleExclamation} aria-hidden="true" /> {error}</div>}
      {notice && <div className="approval-success" role="status">{notice}</div>}
      {canWrite && <form className="documents-upload" onSubmit={(event)=>void submit(event)}>
        <label>{type==='photo'?'Фотография JPG или PNG до 5 МБ':'Файл PDF, JPG или PNG'}<input ref={input} type="file" accept={type==='photo'?'.jpg,.jpeg,.png,image/jpeg,image/png':'.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'} required onChange={(event)=>setFile(event.target.files?.[0] ?? null)} /></label>
        <label>Тип документа<select value={type} onChange={(event)=>{setType(event.target.value as EmployeeDocument['documentType']);setFile(null);if(input.current)input.current.value='';}}>{Object.entries(types).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>Срок действия, если есть<input type="date" disabled={type==='photo'} value={type==='photo'?'':expiresOn} onChange={(event)=>setExpiresOn(event.target.value)} /></label>
        <button className="primary-button" type="submit" disabled={!file || busy}><FontAwesomeIcon icon={faFileArrowUp} aria-hidden="true" /> {busy?'Загружаем…':type==='photo'?'Загрузить / заменить фото':'Загрузить документ'}</button>
      </form>}
      {!items ? <p className="detail-muted" aria-live="polite">Загружаем список документов…</p> : !items.length ? <p className="detail-muted">Документов пока нет.</p> :
        <ul className="documents-list">{items.map((item)=><li key={item.id}>
          <div className="document-main"><strong>{item.originalName}</strong><span>{types[item.documentType]} · {date(item.createdAt)}{item.expiresOn ? ` · до ${item.expiresOn.split('-').reverse().join('.')}` : ''}</span><span className={`document-status document-status-${item.status}`}>{item.status==='error' && item.scanAttempts>=3 ? 'Требуется проверка администратором' : statuses[item.status]}</span>{item.status==='error' && item.scanAttempts<3 && <small>Повторная проверка запланирована · попытка {item.scanAttempts} из 3</small>}</div>
          <div className="document-actions">{item.status==='clean' && <button type="button" className="secondary-button" onClick={()=>void download(item)}><FontAwesomeIcon icon={faArrowDown} aria-hidden="true" /> Скачать</button>}{canWrite && item.status!=='archived' && <button type="button" className="document-archive-button" onClick={()=>{setArchiving(item.id);setArchiveReason('');}}><FontAwesomeIcon icon={faBoxArchive} aria-hidden="true" /> В архив</button>}</div>
          {archiving===item.id && <form className="document-archive-form" onSubmit={(event)=>void archive(event,item)}><label>Причина архивирования<input required minLength={3} maxLength={500} value={archiveReason} onChange={(event)=>setArchiveReason(event.target.value)} /></label><button className="secondary-button" type="submit" disabled={busy}>Подтвердить</button><button className="document-archive-button" type="button" onClick={()=>setArchiving(null)}>Отмена</button></form>}
        </li>)}</ul>}
    </>}
  </section>;
}
