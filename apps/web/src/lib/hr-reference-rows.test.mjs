import assert from 'node:assert/strict';
import { test } from 'node:test';
import { referenceRows } from './hr-reference-rows.ts';

function position(id, nameRu, parentName, usageCount) {
  return { id, category: 'position', code: id, nameRu, nameTg: null, nameEn: null,
    sourceNodeId: id, parentName, sortOrder: 0, isActive: true, canRestore: false,
    usageCount, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
}

test('one title groups staffing slots from every matching position branch', () => {
  const rows = referenceRows('position', [
    position('00000000-0000-4000-8000-000000000001', 'Директор департамента', 'Департамент продаж', 1),
    position('00000000-0000-4000-8000-000000000002', ' Директор  департамента ', 'Департамент маркетинга', 1),
    position('00000000-0000-4000-8000-000000000003', 'директор департамента', 'Финансовый департамент', 1),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.usageCount, 3);
  assert.deepEqual(rows[0]?.entries.map((entry) => entry.parentName),
    ['Департамент маркетинга', 'Департамент продаж', 'Финансовый департамент']);
});

test('other dictionaries retain separate rows', () => {
  const entries = [position('00000000-0000-4000-8000-000000000001', 'Тест', 'Один', 1),
    position('00000000-0000-4000-8000-000000000002', 'Тест', 'Два', 1)];
  assert.equal(referenceRows('department', entries).length, 2);
});

test('cities are ordered alphabetically by Russian name regardless of stored order', () => {
  const entries = [
    {...position('00000000-0000-4000-8000-000000000001', 'Яван', null, 0), category: 'city', sortOrder: 1},
    {...position('00000000-0000-4000-8000-000000000002', 'Айни', null, 0), category: 'city', sortOrder: 99},
    {...position('00000000-0000-4000-8000-000000000003', 'Бохтар', null, 0), category: 'city', sortOrder: 0},
  ];
  assert.deepEqual(referenceRows('city', entries).map((entry) => entry.nameRu), ['Айни', 'Бохтар', 'Яван']);
});
