import type { OrganizationNode } from '@ttl-hr/contracts';

export type DepartmentHierarchyRow = { node: OrganizationNode; depth: number; parentId: string | null };

const alphabetic = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

/** Show departments and the leadership positions that connect them. */
export function departmentHierarchyRows(roots: OrganizationNode[], includeArchived = false): DepartmentHierarchyRow[] {
  function visit(node: OrganizationNode, depth: number, parentId: string | null): DepartmentHierarchyRow[] {
    if (!includeArchived && node.effectiveStatus !== 'active') return [];
    const children = [...node.children].sort((a, b) => alphabetic.compare(a.name, b.name))
      .flatMap((child) => visit(child, depth + 1, node.id));
    if (node.kind !== 'unit' && !children.length) return [];
    return [{ node, depth, parentId }, ...children];
  }
  return roots.flatMap((root) => visit(root, 0, null));
}

/** Keep units with child branches compact until their row is expanded. */
export function compactDepartmentHierarchyRows(rows: DepartmentHierarchyRow[], expandedIds: ReadonlySet<string>): DepartmentHierarchyRow[] {
  const byId = new Map(rows.map((row) => [row.node.id, row]));
  const collapsible = new Set(rows.filter((row, index) => rows[index + 1]?.depth > row.depth).map((row) => row.node.id));
  return rows.filter((row) => {
    let parentId = row.parentId;
    while (parentId) {
      if (collapsible.has(parentId) && !expandedIds.has(parentId)) return false;
      parentId = byId.get(parentId)?.parentId ?? null;
    }
    return true;
  });
}

export function departmentHierarchyDescendants(rows: DepartmentHierarchyRow[]): Map<string, { units: number; leaders: number }> {
  return new Map(rows.map((row, index) => {
    let units = 0;
    let leaders = 0;
    for (let next = index + 1; next < rows.length && rows[next]!.depth > row.depth; next++) {
      if (rows[next]!.node.kind === 'unit') units++;
      else leaders++;
    }
    return [row.node.id, { units, leaders }];
  }));
}

/** Identical active unit names under the same parent need review, not silent hiding. */
export function duplicateSiblingDepartments(rows: DepartmentHierarchyRow[]): Set<string> {
  const seen = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const { node, parentId } of rows) {
    if (node.kind !== 'unit' || node.effectiveStatus !== 'active') continue;
    const name = node.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
    const key = `${parentId ?? ''}\u0000${name}`;
    const first = seen.get(key);
    if (first) { duplicates.add(first); duplicates.add(node.id); }
    else seen.set(key, node.id);
  }
  return duplicates;
}

export function canMoveDepartment(roots: OrganizationNode[], sourceId: string, targetId: string): boolean {
  const source = findOrganizationNode(roots, sourceId, null);
  return source?.node.kind === 'unit' && canMoveOrganizationNode(roots, sourceId, targetId);
}

function findOrganizationNode(roots: OrganizationNode[], id: string, parentId: string | null): { node: OrganizationNode; parentId: string | null } | null {
  for (const node of roots) {
    if (node.id === id) return { node, parentId };
    const nested = findOrganizationNode(node.children, id, node.id);
    if (nested) return nested;
  }
  return null;
}

export function canMoveOrganizationNode(roots: OrganizationNode[], sourceId: string, targetId: string): boolean {
  const source = findOrganizationNode(roots, sourceId, null);
  const target = findOrganizationNode(roots, targetId, null);
  if (!source || !target || source.node.id === 'ceo' || source.node.effectiveStatus !== 'active' ||
      target.node.effectiveStatus !== 'active' || sourceId === targetId || source.parentId === targetId) return false;
  function contains(node: OrganizationNode, id: string): boolean {
    return node.children.some((child) => child.id === id || contains(child, id));
  }
  return !contains(source.node, targetId);
}
