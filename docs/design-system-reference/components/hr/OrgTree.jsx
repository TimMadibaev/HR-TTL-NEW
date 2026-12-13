import React from 'react';
import { DragHandle } from './DragHandle.jsx';
import { StatusBadge } from '../data/StatusBadge.jsx';
import { OverflowMenu } from '../actions/OverflowMenu.jsx';

export function TreeNode({ node, level = 1, expanded, onToggle, selectedId, onSelect, onMoveRequest, draggable = true, dropTargetId, invalidTargetId }) {
  const kids = node.children || [];
  const open = expanded[node.id] !== false;
  const isPos = node.type === 'position';
  const onKey = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowRight' && kids.length && !open) { e.preventDefault(); onToggle(node.id); }
    if (e.key === 'ArrowLeft' && kids.length && open) { e.preventDefault(); onToggle(node.id); }
    if (e.key === 'Enter') { e.preventDefault(); if (onSelect) onSelect(node.id); }
  };
  const cls = 'ttl-tree-node' + (dropTargetId === node.id ? ' ttl-tree-node--drop' : '') + (invalidTargetId === node.id ? ' ttl-tree-node--invalid' : '');
  return (
    <li role="treeitem" aria-level={level} aria-expanded={kids.length ? open : undefined} aria-selected={selectedId === node.id}>
      <div className={cls} aria-selected={selectedId === node.id} tabIndex={0} onKeyDown={onKey} onClick={() => { if (onSelect) onSelect(node.id); }}>
        <button type="button" tabIndex={-1} className={'ttl-tree-node__toggle' + (kids.length ? '' : ' ttl-tree-node__toggle--leaf')} aria-label={open ? 'Свернуть' : 'Развернуть'} onClick={(e) => { e.stopPropagation(); onToggle(node.id); }}>
          <i className={open ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-right'} aria-hidden="true"></i>
        </button>
        {draggable && !node.locked ? <DragHandle label={'Переместить «' + node.name + '»'} tabIndex={-1} /> : null}
        <span className={'ttl-tree-node__icon' + (isPos ? ' ttl-tree-node__icon--position' : '')} aria-hidden="true"><i className={isPos ? 'fa-solid fa-user-tie' : node.type === 'division' ? 'fa-solid fa-building' : 'fa-solid fa-sitemap'}></i></span>
        <span className="ttl-tree-node__label">
          <span className="ttl-tree-node__name">{node.name}</span>
          {node.meta ? <span className="ttl-tree-node__meta" style={{ display: 'block' }}>{node.meta}</span> : null}
        </span>
        {node.status ? <StatusBadge status={node.status} /> : null}
        {invalidTargetId === node.id ? <StatusBadge variant="danger" icon="fa-solid fa-ban">Нельзя переместить сюда</StatusBadge> : null}
        <span onClick={(e) => e.stopPropagation()}>
          <OverflowMenu label={'Действия: ' + node.name} items={[
            { label: 'Открыть', icon: 'fa-regular fa-folder-open' },
            { label: 'Добавить дочерний отдел', icon: 'fa-solid fa-plus', disabled: isPos },
            { label: 'Переместить в…', icon: 'fa-solid fa-arrow-right-arrow-left', onSelect: () => { if (onMoveRequest) onMoveRequest(node); } },
            { separator: true },
            { label: 'Архивировать', icon: 'fa-solid fa-box-archive', danger: true }
          ]} />
        </span>
      </div>
      {kids.length && open ? (
        <ul className="ttl-tree" role="group">
          {kids.map((k) => <TreeNode key={k.id} node={k} level={level + 1} expanded={expanded} onToggle={onToggle} selectedId={selectedId} onSelect={onSelect} onMoveRequest={onMoveRequest} draggable={draggable} dropTargetId={dropTargetId} invalidTargetId={invalidTargetId} />)}
        </ul>
      ) : null}
    </li>
  );
}

export function OrgTree({ nodes = [], selectedId, onSelect, onMoveRequest, draggable = true, label = 'Структура компании', dropTargetId, invalidTargetId, defaultCollapsed = [] }) {
  const init = {};
  defaultCollapsed.forEach((id) => { init[id] = false; });
  const [expanded, setExpanded] = React.useState(init);
  const toggle = (id) => setExpanded((m) => Object.assign({}, m, { [id]: m[id] === false }));
  return (
    <ul className="ttl-tree" role="tree" aria-label={label}>
      {nodes.map((n) => <TreeNode key={n.id} node={n} expanded={expanded} onToggle={toggle} selectedId={selectedId} onSelect={onSelect} onMoveRequest={onMoveRequest} draggable={draggable} dropTargetId={dropTargetId} invalidTargetId={invalidTargetId} />)}
    </ul>
  );
}
