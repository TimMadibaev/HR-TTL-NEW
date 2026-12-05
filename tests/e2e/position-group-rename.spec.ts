import { expect, test } from '@playwright/test';
import { approvedStructure } from '@ttl-hr/contracts';

test('a grouped position can be renamed across its branches', async ({ page }) => {
  const created: Array<{ nodeId: string; newName: string; action: string }> = [];
  const entries = ['position-branch-a', 'position-branch-b'].map((nodeId, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 2}`,
    category: 'position', code: nodeId, nameRu: 'Инженер', nameTg: 'Муҳандис', nameEn: null,
    sourceNodeId: nodeId, parentName: index ? 'Технический отдел' : 'Отдел энергетики',
    sortOrder: index, isActive: true, canRestore: false, usageCount: 1,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/v1/organization/change-requests' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      created.push(input);
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
        id: `00000000-0000-4000-8000-00000000001${created.length}`, nodeId: input.nodeId,
        nodeName: 'Инженер', action: 'rename', newName: input.newName, newNameTg: null,
        newParentId: null, newKind: null, status: 'pending_approval', effectiveDate: input.effectiveDate,
        basis: input.basis, createdByName: 'Admin', createdAt: '2026-12-05T00:00:00.000Z',
        decidedByName: null, decidedAt: null, rejectionReason: null, conflictReason: null,
        orderNumber: null, orderDate: null,
      }) });
    }
    if (route.request().method() !== 'GET') return route.fulfill({ status: 500, body: `Unexpected write ${path}` });
    const response = path === '/api/v1/auth/session'
      ? { user: { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.invalid', displayName: 'Admin', role: 'platform_admin' }, csrfToken: 'test-csrf' }
      : path === '/api/v1/organization/tree' ? approvedStructure
      : path === '/api/v1/hr-references/catalog' ? {
          category: url.searchParams.get('category'), total: url.searchParams.get('category') === 'position' ? 2 : 0,
          items: url.searchParams.get('category') === 'position' ? entries : [],
        }
      : path === '/api/v1/hr-references/profile' ? {
          id: 1, legalNameRu: 'ЗАО «Телекомм Технолоджи»', legalNameTg: '', legalNameEn: '', shortName: 'TTL',
          legalForm: null, taxId: null, registrationNo: null, addressRu: null, addressTg: null, addressEn: null,
          phone: null, email: null, website: null, logoUrl: null, logoAlt: null, updatedAt: '2026-01-01T00:00:00.000Z',
        }
      : path === '/api/v1/admin-approval-policy' ? { enabled: false }
      : path === '/api/v1/organization-brand' ? { legalNameRu: 'ЗАО «Телекомм Технолоджи»', shortName: 'TTL', logoUrl: null, logoAlt: null }
      : null;
    if (!response) return route.fulfill({ status: 404, body: `Unmocked ${path}` });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
  });

  await page.goto('/dictionaries');
  await page.locator('.dictionary-select-label select').selectOption('position');
  await expect(page.getByRole('button', { name: 'Показать ветки (2)' })).toBeVisible();
  await page.getByRole('button', { name: 'Изменить название должности во всех ветках: Инженер' }).click();
  const dialog = page.getByRole('dialog', { name: 'Изменить название должности во всех ветках' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('2 действующих веток');
  await dialog.getByLabel('Название (русский)').fill('Ведущий инженер');
  await dialog.getByLabel('Основание изменения').fill('Приказ об изменении структуры');
  await dialog.getByRole('button', { name: 'Отправить директору' }).click();
  await expect(dialog).toBeHidden();
  expect(created.map(({ nodeId }) => nodeId)).toEqual(['position-branch-a', 'position-branch-b']);
  expect(created.every(({ action, newName }) => action === 'rename' && newName === 'Ведущий инженер')).toBe(true);
  await page.getByRole('button', { name: 'Удалить должность из всех веток: Инженер' }).click();
  const archiveDialog = page.getByRole('dialog', { name: 'Удалить должность из всех веток' });
  await expect(archiveDialog).toContainText('Сначала закройте штатные единицы (2)');
  await expect(archiveDialog.getByRole('button', { name: 'Отправить директору' })).toBeDisabled();
});

test('a position without staffing can be archived in every branch', async ({ page }) => {
  const created: Array<{ nodeId: string; action: string }> = [];
  const entries = ['position-branch-a', 'position-branch-b'].map((nodeId, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 2}`,
    category: 'position', code: nodeId, nameRu: 'Электрик', nameTg: 'Барқчӣ', nameEn: null,
    sourceNodeId: nodeId, parentName: index ? 'Технический отдел' : 'Отдел энергетики',
    sortOrder: index, isActive: true, canRestore: false, usageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/v1/organization/change-requests' && route.request().method() === 'POST') {
      const input = route.request().postDataJSON();
      created.push(input);
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
        id: `00000000-0000-4000-8000-00000000001${created.length}`, nodeId: input.nodeId,
        nodeName: 'Электрик', action: 'archive', newName: null, newNameTg: null,
        newParentId: null, newKind: null, status: 'pending_approval', effectiveDate: input.effectiveDate,
        basis: input.basis, createdByName: 'Admin', createdAt: '2026-12-05T00:00:00.000Z',
        decidedByName: null, decidedAt: null, rejectionReason: null, conflictReason: null,
        orderNumber: null, orderDate: null,
      }) });
    }
    if (route.request().method() !== 'GET') return route.fulfill({ status: 500, body: `Unexpected write ${path}` });
    const response = path === '/api/v1/auth/session'
      ? { user: { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.invalid', displayName: 'Admin', role: 'platform_admin' }, csrfToken: 'test-csrf' }
      : path === '/api/v1/organization/tree' ? approvedStructure
      : path === '/api/v1/hr-references/catalog' ? {
          category: url.searchParams.get('category'), total: url.searchParams.get('category') === 'position' ? 2 : 0,
          items: url.searchParams.get('category') === 'position' ? entries : [],
        }
      : path === '/api/v1/hr-references/profile' ? {
          id: 1, legalNameRu: 'ЗАО «Телекомм Технолоджи»', legalNameTg: '', legalNameEn: '', shortName: 'TTL',
          legalForm: null, taxId: null, registrationNo: null, addressRu: null, addressTg: null, addressEn: null,
          phone: null, email: null, website: null, logoUrl: null, logoAlt: null, updatedAt: '2026-01-01T00:00:00.000Z',
        }
      : path === '/api/v1/admin-approval-policy' ? { enabled: false }
      : path === '/api/v1/organization-brand' ? { legalNameRu: 'ЗАО «Телекомм Технолоджи»', shortName: 'TTL', logoUrl: null, logoAlt: null }
      : path === '/api/v1/staffing' ? { items: [], totals: { plannedFte: 0, occupiedFte: 0, vacantFte: 0, overstaffedFte: 0 } }
      : path === '/api/v1/staffing/change-requests' ? { items: [] }
      : null;
    if (!response) return route.fulfill({ status: 404, body: `Unmocked ${path}` });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
  });

  await page.goto('/dictionaries');
  await page.locator('.dictionary-select-label select').selectOption('position');
  await page.getByRole('button', { name: 'Удалить должность из всех веток: Электрик' }).click();
  const dialog = page.getByRole('dialog', { name: 'Удалить должность из всех веток' });
  await expect(dialog).toContainText('во всех 2 ветках');
  await expect(dialog).toContainText('Технический отдел');
  await dialog.getByLabel('Основание').fill('Приказ об изменении структуры');
  await dialog.getByRole('button', { name: 'Отправить директору' }).click();
  await expect(dialog).toBeHidden();
  expect(created.map(({ nodeId }) => nodeId)).toEqual(['position-branch-a', 'position-branch-b']);
  expect(created.every(({ action }) => action === 'archive')).toBe(true);
});
