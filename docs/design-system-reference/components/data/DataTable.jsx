import React from 'react';
import { SortableHeader } from './SortableHeader.jsx';
import { Skeleton } from '../feedback/Skeleton.jsx';
import { EmptyState } from '../feedback/EmptyState.jsx';

export function DataTable({ columns = [], rows = [], rowKey = 'id', sort, onSort, loading = false, empty, caption, selectedKey, onRowClick, minWidth = 720 }) {
  const alignCls = (c) => [c.align === 'right' && 'is-num', c.align === 'center' && 'is-center', c.nowrap && 'is-nowrap', c.actions && 'is-actions'].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <div className="ttl-table-hint" aria-hidden="true"><i className="fa-solid fa-arrows-left-right"></i>Таблицу можно прокрутить по горизонтали</div>
      <div className="ttl-table-wrap" role="region" aria-label={caption} tabIndex={0}>
        <table className="ttl-table" style={{ minWidth: minWidth }} aria-busy={loading || undefined}>
          {caption ? <caption className="ttl-sr">{caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort && sort.key === c.key;
                return (
                  <th key={c.key} className={alignCls(c)} style={c.width ? { width: c.width } : undefined} aria-sort={c.sortable ? (active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
                    {c.sortable ? <SortableHeader label={c.label} active={!!active} direction={active ? sort.dir : 'asc'} onClick={() => { if (onSort) onSort({ key: c.key, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' }); }} /> : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? Array.from({ length: 5 }, (_, i) => (
              <tr key={'sk' + i}>{columns.map((c) => <td key={c.key}><Skeleton width={c.actions ? 32 : '70%'} /></td>)}</tr>
            )) : rows.length ? rows.map((r) => (
              <tr key={r[rowKey]} aria-selected={selectedKey === r[rowKey] ? 'true' : undefined} onClick={onRowClick ? () => onRowClick(r) : undefined} style={onRowClick ? { cursor: 'pointer' } : undefined}>
                {columns.map((c) => <td key={c.key} className={alignCls(c)}>{c.render ? c.render(r) : r[c.key]}</td>)}
              </tr>
            )) : (
              <tr><td colSpan={columns.length} style={{ padding: 0 }}>{empty || <EmptyState variant="search" />}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
