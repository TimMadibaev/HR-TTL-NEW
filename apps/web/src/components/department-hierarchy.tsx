'use client';

import { useMemo, useRef, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowsUpDownLeftRight, faBriefcase, faBuilding, faChevronDown, faChevronRight, faGripVertical, faPen, faRotateLeft, faTrash } from '@fortawesome/free-solid-svg-icons';
import type { HrReferenceEntry, OrganizationNode, OrganizationTree } from '@ttl-hr/contracts';
import { canMoveOrganizationNode, compactDepartmentHierarchyRows, departmentHierarchyDescendants, departmentHierarchyRows, duplicateSiblingDepartments } from '@/lib/department-hierarchy';

const unitCountLabel = (count: number) => `${count} ${count % 10 === 1 && count % 100 !== 11 ? 'подразделение' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? 'подразделения' : 'подразделений'}`;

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
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(rows.filter((row) => row.depth === 0).map((row) => row.node.id)));
  const visibleRows = useMemo(() => compactDepartmentHierarchyRows(rows, expandedIds), [rows, expandedIds]);
  const descendants = useMemo(() => departmentHierarchyDescendants(rows), [rows]);
  const collapsibleIds = useMemo(() => new Set([...descendants].filter(([, count]) => count.units + count.leaders > 0).map(([id]) => id)), [descendants]);
  const duplicateIds = useMemo(() => duplicateSiblingDepartments(rows), [rows]);
  const totalUnits = rows.filter(({ node }) => node.kind === 'unit').length;
  const visibleUnits = visibleRows.filter(({ node }) => node.kind === 'unit').length;
  const allExpanded = [...collapsibleIds].every((id) => expandedIds.has(id));
  const allCollapsed = [...collapsibleIds].every((id) => !expandedIds.has(id));
  const entriesByNode = useMemo(() => new Map(entries.filter((entry) => entry.sourceNodeId).map((entry) => [entry.sourceNodeId, entry])), [entries]);
  const namesByNode = useMemo(() => new Map(rows.map(({ node }) => [node.id, node.name])), [rows]);
  const nodesById = useMemo(() => new Map(rows.map(({ node }) => [node.id, node])), [rows]);
  const draggedRef = useRef<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);

  return <div className="dictionary-hierarchy">
    <div className="dictionary-hierarchy-intro"><div><h3>Структура подразделений</h3><p>Стрелка раскрывает ветку; «Переместить» меняет подчинение.</p></div><div className="dictionary-hierarchy-controls"><span>Показано {visibleUnits} из {totalUnits} подразделений</span><button className="secondary-button" type="button" disabled={allExpanded} onClick={() => setExpandedIds(new Set(collapsibleIds))}>Развернуть всё</button><button className="secondary-button" type="button" disabled={allCollapsed} onClick={() => setExpandedIds(new Set())}>Свернуть всё</button></div></div>
    {duplicateIds.size > 0 && <p className="dictionary-duplicate-notice" role="status">Найдены одинаковые названия подразделений в одной ветке. Проверьте отмеченные строки перед архивированием.</p>}
    <div className="dictionary-table-wrap"><table className="dictionary-table dictionary-hierarchy-table"><thead><tr><th>Подчинение и название</th><th>Название (тадж.)</th><th>Должностей</th><th>Действия</th></tr></thead><tbody>
      {visibleRows.map(({ node, depth, parentId }) => {
        const entry = entriesByNode.get(node.id);
        const isUnit = node.kind === 'unit';
        const canDrag = node.id !== 'ceo' && !!entry?.isActive && !busy;
        const canDrop = !!draggedId && canMoveOrganizationNode(tree.roots, draggedId, node.id);
        const collapsible = collapsibleIds.has(node.id);
        const expanded = expandedIds.has(node.id);
        const childCount = descendants.get(node.id) ?? { units: 0, leaders: 0 };
        return <tr key={node.id} className={`${isUnit ? 'dictionary-hierarchy-unit' : 'dictionary-hierarchy-leader'}${collapsible ? ' dictionary-hierarchy-parent' : ''}${duplicateIds.has(node.id) ? ' dictionary-hierarchy-duplicate' : ''}${node.effectiveStatus !== 'active' ? ' dictionary-hierarchy-archived' : ''}${draggedId === node.id ? ' dictionary-hierarchy-dragging' : ''}${targetId === node.id && canDrop ? ' dictionary-hierarchy-target' : ''}`}
          onDragOver={(event) => { const sourceId = draggedRef.current || draggedId; if (!sourceId || !canMoveOrganizationNode(tree.roots, sourceId, node.id)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setTargetId(node.id); }}
          onDrop={(event) => { event.preventDefault(); const sourceId = event.dataTransfer.getData('text/plain') || draggedRef.current || draggedId; draggedRef.current = null; setDraggedId(null); setTargetId(null); if (sourceId && canMoveOrganizationNode(tree.roots, sourceId, node.id)) { const source = nodesById.get(sourceId); if (source) onMove(source, node.id); } }}>
          <td><div className={`dictionary-hierarchy-name dictionary-depth-${Math.min(depth, 7)}`}>
            {collapsible ? <button className="dictionary-branch-toggle" type="button" aria-label={`${expanded ? 'Свернуть' : 'Развернуть'} ${node.name} — ${unitCountLabel(childCount.units)} в ветке`} aria-expanded={expanded} onClick={() => setExpandedIds((current) => { const next = new Set(current); if (next.has(node.id)) next.delete(node.id); else next.add(node.id); return next; })}><FontAwesomeIcon icon={expanded ? faChevronDown : faChevronRight} aria-hidden="true" /></button> : <span className="dictionary-branch-placeholder" aria-hidden="true" />}
            {canDrag ? <button className="dictionary-drag-handle" type="button" draggable aria-label={`Перетащить ${isUnit?'подразделение':'должность'} «${node.name}»`} title="Перетащить в другую ветку" onDragStart={(event) => { event.dataTransfer.setData('text/plain', node.id); event.dataTransfer.effectAllowed = 'move'; draggedRef.current = node.id; setDraggedId(node.id); }} onDragEnd={() => { draggedRef.current = null; setDraggedId(null); setTargetId(null); }}><FontAwesomeIcon icon={faGripVertical} aria-hidden="true" /></button> : <span className="dictionary-drag-placeholder" aria-hidden="true" />}
            <span className="dictionary-hierarchy-icon"><FontAwesomeIcon icon={isUnit ? faBuilding : faBriefcase} aria-hidden="true" /></span>
            <span className="dictionary-hierarchy-label"><strong>{node.name}</strong><small>{isUnit ? 'Подразделение' : 'Руководитель'}{parentId ? ` · ${namesByNode.get(parentId) ?? 'вышестоящая ветка'}` : ''}{node.effectiveStatus !== 'active' ? ' · Архив' : ''}</small></span>
            {collapsible && !expanded && <span className="dictionary-branch-count">{childCount.units ? unitCountLabel(childCount.units) : `${childCount.leaders} руководителей`}</span>}
            {duplicateIds.has(node.id) && <span className="dictionary-duplicate-label">Повтор в ветке</span>}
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
