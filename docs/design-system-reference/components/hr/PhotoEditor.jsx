import React from 'react';

export function PhotoEditor({ src, name = '', state = 'default', progress = 0, canEdit = false, onEdit, width = 168 }) {
  const showImg = src && state !== 'no-consent';
  return (
    <div className={'ttl-photo' + (state === 'error' ? ' ttl-photo--error' : '')} style={{ width: width }}>
      {showImg ? <img src={src} alt={'Фото: ' + name} /> : (
        <div className="ttl-photo__ph">
          <i className={state === 'error' ? 'fa-solid fa-image' : state === 'no-consent' ? 'fa-solid fa-eye-slash' : 'fa-solid fa-user'} aria-hidden="true" style={state === 'error' ? { color: 'var(--color-danger)' } : undefined}></i>
          <span>{state === 'error' ? 'Файл не загружен: JPG или PNG до 5 МБ' : state === 'no-consent' ? 'Нет согласия на публикацию фото' : 'Фото не загружено'}</span>
        </div>
      )}
      {canEdit ? <button type="button" className="ttl-iconbtn ttl-iconbtn--compact ttl-photo__edit" aria-label={src ? 'Заменить фото' : 'Загрузить фото'} title={src ? 'Заменить фото' : 'Загрузить фото'} onClick={onEdit}><i className="fa-solid fa-pen" aria-hidden="true"></i></button> : null}
      {state === 'uploading' ? (
        <div className="ttl-photo__foot">
          <div className="ttl-progress" role="progressbar" aria-label="Загрузка фото" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} style={{ background: 'var(--surface-card)' }}><div className="ttl-progress__bar" style={{ width: progress + '%' }}></div></div>
        </div>
      ) : null}
    </div>
  );
}
