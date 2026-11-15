'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotateRight, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import { getDocumentScanAlerts, type DocumentScanAlert } from '@/lib/documents';

export function DocumentScanAlerts() {
  const [items,setItems]=useState<DocumentScanAlert[]|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const timer=window.setInterval(()=>setRefresh((value)=>value+1),60_000);
    return ()=>window.clearInterval(timer);
  },[]);
  useEffect(()=>{
    let active=true;
    getDocumentScanAlerts().then((value)=>{if(active){setItems(value);setError(null);}})
      .catch((cause:unknown)=>{if(active)setError(cause instanceof Error ? cause.message : 'Оповещения не загрузились.');});
    return ()=>{active=false;};
  },[refresh]);
  return <section className="employee-info-panel document-alert-panel" aria-labelledby="document-alert-heading">
    <div className="document-alert-heading"><div><h2 id="document-alert-heading">Проверка документов</h2><p className="detail-muted">Файлы, недоступные после трёх попыток проверки. Попросите кадровика архивировать файл и загрузить его заново.</p></div><button className="secondary-button" type="button" onClick={()=>setRefresh((value)=>value+1)}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    {error ? <p className="form-error" role="alert">{error}</p> : !items ? <p className="detail-muted" aria-live="polite">Проверяем оповещения…</p> :
      !items.length ? <p className="detail-muted">Критических ошибок проверки нет.</p> : <ul className="document-alert-list">{items.map((item)=><li key={item.documentId}><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" /><span><strong>{item.originalName}</strong><small>{item.employeeFullName} · {item.scanAttempts} попытки. Файл недоступен для скачивания.</small></span><Link className="secondary-button" href={`/employees/${encodeURIComponent(item.employeeId)}#documents-heading`}>Открыть карточку</Link></li>)}</ul>}
  </section>;
}
