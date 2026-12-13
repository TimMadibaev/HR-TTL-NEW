import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canMoveDepartment, canMoveOrganizationNode } from '../apps/web/src/lib/department-hierarchy.ts';

const node = (id, kind, children = []) => ({ id, name: id, kind, status: 'active', effectiveStatus: 'active', children });
const roots = [node('ceo', 'position', [
  node('technical-director', 'position', [node('billing', 'unit')]),
  node('deputy', 'position', [node('sales', 'unit')]),
])];

test('leadership positions can move to another branch, retaining their children', () => {
  assert.equal(canMoveOrganizationNode(roots, 'technical-director', 'deputy'), true);
  assert.equal(canMoveOrganizationNode(roots, 'billing', 'deputy'), true);
  assert.equal(canMoveDepartment(roots, 'technical-director', 'deputy'), false);
});

test('root, current parent, and descendants are invalid destinations', () => {
  assert.equal(canMoveOrganizationNode(roots, 'ceo', 'deputy'), false);
  assert.equal(canMoveOrganizationNode(roots, 'technical-director', 'ceo'), false);
  assert.equal(canMoveOrganizationNode(roots, 'technical-director', 'billing'), false);
  assert.equal(canMoveOrganizationNode(roots, 'billing', 'technical-director'), false);
});
