import React from 'react';

export function FileUpload({ label, hint = 'PDF, DOCX или JPG, до 10 МБ', accept, multiple = false, error, onFiles, title = 'Перетащите файл сюда или выберите на компьютере', id }) {
  const auto = 'fu-' + React.useId().replace(/:/g, '');
  const fid = id || auto;
  const [over, setOver] = React.useState(false);
  const input = React.useRef(null);
  const take = (list) => { if (onFiles && list && list.length) onFiles(Array.from(list)); };
  return (
    <div className="ttl-field">
      {label ? <span className="ttl-label" id={fid + '-label'}>{label}</span> : null}
      <div role="button" tabIndex={0} aria-labelledby={label ? fid + '-label' : undefined} aria-describedby={fid + '-hint'} className={'ttl-drop' + (over ? ' ttl-drop--over' : '') + (error ? ' ttl-drop--error' : '')}
        onClick={() => input.current && input.current.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (input.current) input.current.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
        <span className="ttl-drop__icon" aria-hidden="true"><i className="fa-solid fa-arrow-up-from-bracket"></i></span>
        <strong>{title}</strong>
        <span id={fid + '-hint'}>{hint}</span>
      </div>
      <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => take(e.target.files)} />
      {error ? <div className="ttl-error-text"><i className="fa-solid fa-circle-exclamation" aria-hidden="true"></i><span>{error}</span></div> : null}
    </div>
  );
}
