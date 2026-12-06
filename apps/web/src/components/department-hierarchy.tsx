'use client';

import { useMemo, useRef, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowsUpDownLeftRight, faBriefcase, faBuilding, faChevronDown, faChevronRight, faGripVertical, faPen, faRotateLeft, faTrash } from '@fortawesome/free-solid-svg-icons';
import type { HrReferenceEntry, OrganizationNode, OrganizationTree } from '@ttl-hr/contracts';
import { canMoveOrganizationNode, compactDepartmentHierarchyRows, departmentHierarchyRows } from '@/lib/department-hierarchy';

export function DepartmentHierarchy({ tree, entries, includeArchived, busy, onEdit, onArchive, onMove }: {
  tree: OrganizationTree;
  entries: HrReferenceEntry[];
  includeArchived: boolean;
  busy: boolean;
  onEdit: (entry: HrReferenceEntry) => void;
  onArchive: (entry: HrReferenceEntry) => void;
  onMove: (node: OrganizationNode, targetId?: string) => void;
}) {
  const rows = useMemo(() => departmentHierarchyRows(tree.roots, includeArchived), [tree.roots, includeArchived]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const visibleRows = useMemo(() => compactDepartmentHierarchyRows(rows, expandedIds), [rows, expandedIds]);
  const collapsibleIds = useMemo(() => new Set(rows.filter((row, index) => row.node.kind === 'unit' && rows[index + 1]?.depth > row.depth).map((row) => row.node.id)), [rows]);
  const entriesByNode = useMemo(() => new Map(entries.filter((entry) => entry.sourceNodeId).map((entry) => [entry.sourceNodeId, entry])), [entries]);
  const namesByNode = useMemo(() => new Map(rows.map(({ node }) => [node.id, node.name])), [rows]);
  const nodesById = useMemo(() => new Map(rows.map(({ node }) => [node.id, node])), [rows]);
  const draggedRef = useRef<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);

  return <div className="dictionary-hierarchy">
    <div className="dictionary-hierarchy-intro"><div><h3>Структура подразделений</h3><p>Подчинение показано как в организационной схеме. Перетащите подразделение или руководящую должность в новую ветку. Кнопка «Переместить» работает также с клавиатуры и на телефоне.</p></div><span>{rows.filter(({ node }) => node.kind === 'unit').length} подразделений</span></div>
    <div className="dictionary-table-wrap"><table className="dictionary-table dictionary-hierarchy-table"><thead><tr><th>Подчинение и название</th><th>Название (тадж.)</th><th>Должностей</th><th>Действия</th></tr></thead><tbody>
      {visibleRows.map(({ node, depth, parentId }) => {
        const entry = entriesByNode.get(node.id);
        const isUnit = node.kind === 'unit';
        const canDrag = node.id !== 'ceo' && !!entry?.isActive && !busy;
        const canDrop = !!draggedId && canMoveOrganizationNode(tree.roots, draggedId, node.id);
        const collapsible = collapsibleIds.has(node.id);
        const expanded = expandedIds.has(node.id);
        return <tr key={node.id} className={`${isUnit ? 'dictionary-hierarchy-unit' : 'dictionary-hierarchy-leader'}${node.effectiveStatus !== 'active' ? ' dictionary-hierarchy-archived' : ''}${draggedId === node.id ? ' dictionary-hierarchy-dragging' : ''}${targetId === node.id && canDrop ? ' dictionary-hierarchy-target' : ''}`}
          onDragOver={(event) => { const sourceId = draggedRef.current || draggedId; if (!sourceId || !canMoveOrganizationNode(tree.roots, sourceId, node.id)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setTargetId(node.id); }}
          onDrop={(event) => { event.preventDefault(); const sourceId = event.dataTransfer.getData('text/plain') || draggedRef.current || draggedId; draggedRef.current = null; setDraggedId(null); setTargetId(null); if (sourceId && canMoveOrganizationNode(tree.roots, sourceId, node.id)) { const source = nodesById.get(sourceId); if (source) onMove(source, node.id); } }}>
          <td><div className={`dictionary-hierarchy-name dictionary-depth-${Math.min(depth, 7)}`}>
            {collapsible ? <button className="dictionary-branch-toggle" type="button" aria-label={`${expanded ? 'Свернуть' : 'Развернуть'} ${node.name}`} aria-expanded={expanded} onClick={() => setExpandedIds((current) => { const next = new Set(current); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; })}><FontAwesomeIcon icon={expanded ? faChevronDown : faChevronRight} aria-hidden="true" /></button> : <span className="dictionary-branch-placeholder" aria-hidden="true" />}
            {canDrag ? <button className="dictionary-drag-handle" type="button" draggable aria-label={`Перетащить ${isUnit?'подразделение':'должность'} «${node.name}»`} title="Перетащить в другую ветку" onDragStart={(event) => { event.dataTransfer.setData('text/plain', node.id); event.dataTransfer.effectAllowed = 'move'; draggedRef.current = node.id; setDraggedId(node.id); }} onDragEnd={() => { draggedRef.current = null; setDraggedId(null); setTargetId(null); }}><FontAwesomeIcon icon={faGripVertical} aria-hidden="true" /></button> : <span className="dictionary-drag-placeholder" aria-hidden="true" />}
            <span className="dictionary-hierarchy-icon"><FontAwesomeIcon icon={isUnit ? faBuilding : faBriefcase} aria-hidden="true" /></span>
            <span><strong>{node.name}</strong><small>{isUnit ? 'Подразделение' : 'Руководитель'}{parentId ? ` · ${namesByNode.get(parentId) ?? 'вышестоящая ветка'}` : ''}{node.effectiveStatus !== 'active' ? ' · Архив' : ''}</small></span>
          </div></td>
          <td>{entry?.nameTg || '—'}</td>
          <td>{isUnit ? <span className="dictionary-count">{entry?.usageCount ?? 0}</span> : '—'}</td>
          <td>{entry ? <div className="dictionary-actions">
            <button className="icon-button" type="button" aria-label={`Изменить ${isUnit?'названия':'должность'}: ${node.name}`} title={isUnit?'Изменить названия':'Изменить должность'} disabled={!entry.isActive || busy} onClick={() => onEdit(entry)}><FontAwesomeIcon icon={faPen} aria-hidden="true" /></button>
            {node.id !== 'ceo' && <><button className="icon-button" type="button" aria-label={`Переместить ${isUnit?'подразделение':'должность'}: ${node.name}`} title="Переместить" disabled={!entry.isActive || busy} onClick={() => onMove(node)}><FontAwesomeIcon icon={faArrowsUpDownLeftRight} aria-hidden="true" /></button>
            <button className="icon-button dictionary-delete" type="button" aria-label={`${entry.isActive ? 'Архивировать' : 'Восстановить'} ${node.name}`} title={entry.isActive ? 'Архивировать' : 'Восстановить'} disabled={busy || (!entry.isActive && !entry.canRestore)} onClick={() => onArchive(entry)}><FontAwesomeIcon icon={entry.isActive ? faTrash : faRotateLeft} aria-hidden="true" /></button></>}
          </div> : null}</td>
        </tr>;
      })}
    </tbody></table></div>
  </div>;
}
