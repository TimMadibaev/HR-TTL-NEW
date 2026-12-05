import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvedStructure } from '../packages/contracts/dist/index.js';
import { canMoveDepartment, compactDepartmentHierarchyRows, departmentHierarchyRows } from '../apps/web/src/lib/department-hierarchy.ts';

test('department hierarchy follows the approved leadership branches from the workbook', () => {
  const rows = departmentHierarchyRows(approvedStructure.roots);
  const parent = new Map(rows.map(({ node, parentId }) => [node.id, parentId]));
  assert.equal(parent.get('billing'), 'technical-director');
  assert.equal(parent.get('navo-agency'), 'navo');
  assert.equal(parent.get('marketing-research'), 'marketing');
  assert.equal(parent.get('sales'), 'deputy');
  assert.equal(rows.some(({ node }) => node.id === 'quality-engineer'), false);
});

test('a department can move under a director but not under itself or its descendants', () => {
  const roots = approvedStructure.roots;
  assert.equal(canMoveDepartment(roots, 'billing', 'deputy'), true);
  assert.equal(canMoveDepartment(roots, 'billing', 'technical-director'), false);
  assert.equal(canMoveDepartment(roots, 'marketing', 'marketing-research'), false);
  assert.equal(canMoveDepartment(roots, 'marketing', 'marketing'), false);
  assert.equal(canMoveDepartment(roots, 'technical-director', 'marketing'), false);
  const archived = structuredClone(roots);
  archived[0].children.find((node) => node.id === 'technical-director').children.find((node) => node.id === 'billing').effectiveStatus = 'archived';
  assert.equal(canMoveDepartment(archived, 'billing', 'deputy'), false);
});

test('nested departments start compact and expand without hiding sibling branches', () => {
  const rows = departmentHierarchyRows(approvedStructure.roots);
  const compact = compactDepartmentHierarchyRows(rows, new Set());
  assert.equal(compact.some(({ node }) => node.id === 'marketing'), true);
  assert.equal(compact.some(({ node }) => node.id === 'marketing-research'), false);
  assert.equal(compact.some(({ node }) => node.id === 'billing'), true);
  const expanded = compactDepartmentHierarchyRows(rows, new Set(['marketing']));
  assert.equal(expanded.some(({ node }) => node.id === 'marketing-research'), true);
  assert.equal(expanded.some(({ node }) => node.id === 'marketing-ads'), true);
});
