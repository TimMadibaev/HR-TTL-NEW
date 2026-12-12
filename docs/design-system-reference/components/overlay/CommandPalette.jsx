import React from 'react';

export function CommandPalette({ open, onClose, items, onSelect, placeholder = 'Поиск сотрудника, подразделения или раздела', inline = false }) {
  const [q, setQ] = React.useState('');
  const [act, setAct] = React.useState(0);
  const inp = React.useRef(null);
  React.useEffect(() => { if (open && !inline && inp.current) inp.current.focus(); setQ(''); setAct(0); }, [open]);
  if (!open) return null;
  const ql = q.trim().toLowerCase();
  const list = items.filter((i) => !ql || (i.label + ' ' + (i.meta || '')).toLowerCase().includes(ql));
  const groups = [];
  list.forEach((i) => { let g = groups.find((x) => x.name === i.group); if (!g) { g = { name: i.group, items: [] }; groups.push(g); } g.items.push(i); });
  const flat = groups.reduce((a, g) => a.concat(g.items), []);
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAct((a) => Math.min(a + 1, flat.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && flat[act]) { onSelect && onSelect(flat[act]); onClose && onClose(); }
    else if (e.key === 'Escape') { onClose && onClose(); }
  };
  let idx = -1;
  const box = (
    <div className="ttl-cmd" role="dialog" aria-modal={!inline} aria-label="Быстрый поиск">
      <div className="ttl-cmd__search">
        <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
        <input ref={inp} value={q} onChange={(e) => { setQ(e.target.value); setAct(0); }} onKeyDown={key} placeholder={placeholder} aria-label="Быстрый поиск" role="combobox" aria-expanded="true" aria-controls="ttl-cmd-list" />
        <kbd className="ttl-kbd">Esc</kbd>
      </div>
      <div className="ttl-cmd__list" id="ttl-cmd-list" role="listbox">
        {flat.length === 0 ? <div className="ttl-listbox__empty">Ничего не найдено по запросу «{q}»</div> : groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="ttl-cmd__group">{g.name}</div>
            {g.items.map((i) => { idx++; const my = idx; return (
              <div key={i.id} role="option" aria-selected={my === act} className={'ttl-cmd__item' + (my === act ? ' is-active' : '')} onMouseEnter={() => setAct(my)} onClick={() => { onSelect && onSelect(i); onClose && onClose(); }}>
                <i className={(i.icon || 'fa-solid fa-arrow-right') + ' fa-fw'} aria-hidden="true"></i>
                <span style={{ flex: 1, minWidth: 0 }}><span className="ttl-cmd__label">{i.label}</span>{i.meta ? <span className="ttl-cmd__meta">{i.meta}</span> : null}</span>
                {my === act ? <i className="fa-solid fa-arrow-turn-down fa-rotate-90" aria-hidden="true" style={{ color: 'var(--text-muted)', fontSize: 12 }}></i> : null}
              </div>
            ); })}
          </div>
        ))}
      </div>
      <div className="ttl-cmd__foot"><span><kbd className="ttl-kbd">↑</kbd><kbd className="ttl-kbd">↓</kbd> выбор</span><span><kbd className="ttl-kbd">Enter</kbd> открыть</span><span><kbd className="ttl-kbd">Ctrl</kbd>+<kbd className="ttl-kbd">K</kbd> вызвать</span></div>
    </div>
  );
  if (inline) return box;
  return <div className="ttl-dialog-layer" style={{ alignItems: 'flex-start', paddingTop: '12vh' }}><div className="ttl-scrim" onClick={onClose} aria-hidden="true"></div><div style={{ position: 'relative' }}>{box}</div></div>;
}
