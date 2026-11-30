'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCamera, faCircleExclamation, faCropSimple, faFloppyDisk, faRotateLeft,
  faRotateRight, faUpload, faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import type { AuthSession } from '@ttl-hr/contracts';
import { uploadDocument } from '@/lib/documents';

const outputWidth=900;
const outputHeight=1200;
const maxBytes=5*1024*1024;

type LoadedPhoto={image:HTMLImageElement;objectUrl:string;name:string};

function drawPhoto(canvas:HTMLCanvasElement,image:HTMLImageElement,zoom:number,x:number,y:number,rotation:number) {
  const context=canvas.getContext('2d');
  if(!context)return;
  const radians=rotation*Math.PI/180;
  const sideways=Math.abs(rotation%180)===90;
  const rotatedWidth=sideways?image.naturalHeight:image.naturalWidth;
  const rotatedHeight=sideways?image.naturalWidth:image.naturalHeight;
  const scale=Math.max(outputWidth/rotatedWidth,outputHeight/rotatedHeight)*zoom;
  const overflowX=Math.max(0,(rotatedWidth*scale-outputWidth)/2);
  const overflowY=Math.max(0,(rotatedHeight*scale-outputHeight)/2);
  context.save();
  context.fillStyle='white';
  context.fillRect(0,0,outputWidth,outputHeight);
  context.translate(outputWidth/2+(x/100)*overflowX,outputHeight/2+(y/100)*overflowY);
  context.rotate(radians);
  context.drawImage(image,-image.naturalWidth*scale/2,-image.naturalHeight*scale/2,
    image.naturalWidth*scale,image.naturalHeight*scale);
  context.restore();
}

async function loadPhoto(blob:Blob,name:string):Promise<LoadedPhoto> {
  if(!['image/jpeg','image/png'].includes(blob.type)||blob.size===0||blob.size>maxBytes)
    throw new Error('Выберите фотографию JPG или PNG размером не более 5 МБ.');
  const objectUrl=URL.createObjectURL(blob);
  try {
    const image=new Image();image.src=objectUrl;await image.decode();
    if(!image.naturalWidth||!image.naturalHeight)throw new Error('Фотография не читается. Выберите другой файл.');
    return {image,objectUrl,name};
  } catch(cause) {URL.revokeObjectURL(objectUrl);throw cause;}
}

export function EmployeePhotoEditor({employeeId,employeeName,currentPhotoUrl,session,onSaved}:{
  employeeId:string;employeeName:string;currentPhotoUrl:string|null;session:AuthSession;onSaved:()=>void;
}) {
  const [open,setOpen]=useState(false);const [photo,setPhoto]=useState<LoadedPhoto|null>(null);
  const [zoom,setZoom]=useState(1);const [x,setX]=useState(0);const [y,setY]=useState(0);const [rotation,setRotation]=useState(0);
  const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(false);const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);const canvasRef=useRef<HTMLCanvasElement>(null);
  const inputRef=useRef<HTMLInputElement>(null);

  useEffect(()=>()=>{if(photo)URL.revokeObjectURL(photo.objectUrl);},[photo]);
  useEffect(()=>{if(photo&&canvasRef.current)drawPhoto(canvasRef.current,photo.image,zoom,x,y,rotation);},[photo,zoom,x,y,rotation]);

  function replacePhoto(next:LoadedPhoto) {
    setPhoto((current)=>{if(current)URL.revokeObjectURL(current.objectUrl);return next;});
    setZoom(1);setX(0);setY(0);setRotation(0);setError(null);setNotice(null);setOpen(true);
  }
  async function choose(event:ChangeEvent<HTMLInputElement>) {
    const file=event.target.files?.[0];event.target.value='';if(!file)return;
    try {replacePhoto(await loadPhoto(file,file.name));}
    catch(cause) {setError(cause instanceof Error?cause.message:'Не удалось открыть фотографию.');setOpen(true);}
  }
  async function editCurrent() {
    if(!currentPhotoUrl||loading)return;setLoading(true);setError(null);setNotice(null);
    try {
      const response=await fetch(currentPhotoUrl,{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error('Текущую фотографию не удалось загрузить. Обновите страницу и повторите.');
      replacePhoto(await loadPhoto(await response.blob(),'employee-photo.jpg'));
    } catch(cause) {setError(cause instanceof Error?cause.message:'Не удалось открыть фотографию.');setOpen(true);}
    finally {setLoading(false);}
  }
  function reset() {setZoom(1);setX(0);setY(0);setRotation(0);}
  async function save() {
    const canvas=canvasRef.current;if(!photo||!canvas||busy)return;setBusy(true);setError(null);setNotice(null);
    try {
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob((value)=>value?resolve(value):reject(new Error('Не удалось подготовить фотографию.')),'image/jpeg',.92));
      const saved=await uploadDocument(employeeId,new File([blob],'employee-photo.jpg',{type:'image/jpeg'}),'photo','',session.csrfToken);
      if(saved.status==='clean') {
        setNotice('Фотография сохранена. Предыдущая версия перемещена в архив.');onSaved();
        window.setTimeout(()=>setOpen(false),700);
      } else setNotice('Фотография загружена и появится после антивирусной проверки.');
    } catch(cause) {setError(cause instanceof Error?cause.message:'Не удалось сохранить фотографию.');}
    finally {setBusy(false);}
  }

  return <div className="employee-photo-actions">
    <input ref={inputRef} className="employee-photo-file" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"
      aria-label="Выбрать фотографию сотрудника" onChange={(event)=>void choose(event)}/>
    <button className="employee-photo-action" type="button" onClick={()=>inputRef.current?.click()}>
      <FontAwesomeIcon icon={faUpload} aria-hidden="true"/>{currentPhotoUrl?'Заменить фото':'Загрузить фото'}
    </button>
    {currentPhotoUrl&&<button className="employee-photo-action" type="button" disabled={loading} onClick={()=>void editCurrent()}>
      <FontAwesomeIcon icon={faCropSimple} aria-hidden="true"/>{loading?'Открываем…':'Редактировать фото'}
    </button>}
    <Dialog.Root open={open} onOpenChange={(next)=>{if(!busy){setOpen(next);setError(null);setNotice(null);}}}>
      <Dialog.Portal><ReducedMotionConfig><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="employee-photo-dialog"
        aria-describedby="employee-photo-description">
        <div className="employee-editor-head"><div><div className="section-eyebrow">ФОТОГРАФИЯ СОТРУДНИКА</div>
          <Dialog.Title>Подготовить фотографию</Dialog.Title><Dialog.Description id="employee-photo-description">
            Настройте кадр для карточки и служебного удостоверения сотрудника {employeeName}.
          </Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" disabled={busy}
            aria-label="Закрыть редактор фотографии"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
        {error&&<div className="form-error" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true"/> {error}</div>}
        {notice&&<div className="approval-success" role="status">{notice}</div>}
        {photo?<div className="employee-photo-editor-body">
          <div className="employee-photo-preview"><canvas ref={canvasRef} width={outputWidth} height={outputHeight}
            role="img" aria-label={`Предпросмотр фотографии сотрудника ${employeeName}`}/><span aria-hidden="true"/></div>
          <div className="employee-photo-controls">
            <div className="employee-photo-editor-note"><FontAwesomeIcon icon={faCamera} aria-hidden="true"/><p><strong>Кадр 3:4</strong><span>Лицо должно быть хорошо видно, без сильных теней и посторонних объектов.</span></p></div>
            <label>Масштаб <output>{Math.round(zoom*100)}%</output><input type="range" min="1" max="2.5" step="0.01" value={zoom} onChange={(event)=>setZoom(Number(event.target.value))}/></label>
            <label>Положение по горизонтали <output>{x}</output><input type="range" min="-100" max="100" step="1" value={x} onChange={(event)=>setX(Number(event.target.value))}/></label>
            <label>Положение по вертикали <output>{y}</output><input type="range" min="-100" max="100" step="1" value={y} onChange={(event)=>setY(Number(event.target.value))}/></label>
            <div className="employee-photo-rotate" role="group" aria-label="Поворот фотографии">
              <button className="secondary-button" type="button" onClick={()=>setRotation((value)=>(value-90)%360)}><FontAwesomeIcon icon={faRotateLeft} aria-hidden="true"/> Влево</button>
              <button className="secondary-button" type="button" onClick={()=>setRotation((value)=>(value+90)%360)}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Вправо</button>
              <button className="secondary-button" type="button" onClick={reset}>Сбросить</button>
            </div>
            <button className="secondary-button" type="button" onClick={()=>inputRef.current?.click()}><FontAwesomeIcon icon={faUpload} aria-hidden="true"/> Выбрать другое фото</button>
          </div>
        </div>:!error&&<p className="detail-muted" aria-live="polite">Открываем фотографию…</p>}
        <div className="employee-photo-dialog-actions"><Dialog.Close asChild><button className="secondary-button" type="button" disabled={busy}>Отмена</button></Dialog.Close>
          <button className="primary-button" type="button" disabled={!photo||busy} onClick={()=>void save()}><FontAwesomeIcon icon={faFloppyDisk} aria-hidden="true"/> {busy?'Сохраняем…':'Сохранить фотографию'}</button></div>
      </Dialog.Content></ReducedMotionConfig></Dialog.Portal>
    </Dialog.Root>
  </div>;
}
