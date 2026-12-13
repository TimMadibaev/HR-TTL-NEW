import { expect, test } from '@playwright/test';
import { approvedStructure } from '@ttl-hr/contracts';

test('dragging a department opens a move request without changing the structure', async ({ page }) => {
  let writeRequests = 0;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (route.request().method() !== 'GET') {
      writeRequests += 1;
      return route.fulfill({ status: 500, body: 'Unexpected write in drag test' });
    }
    const response = path === '/api/v1/auth/session'
      ? { user: { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.invalid', displayName: 'Admin', role: 'platform_admin' }, csrfToken: 'test-csrf' }
      : path === '/api/v1/organization/tree' ? approvedStructure
      : path === '/api/v1/hr-references/catalog' && url.searchParams.get('category') === 'position'
        ? { category: 'position', total: 0, items: [] }
      : path === '/api/v1/hr-references/catalog' ? { category: 'department', total: 1, items: [{
          id: '00000000-0000-4000-8000-000000000002', category: 'department', code: 'marketing', nameRu: 'Департамент маркетинга', nameTg: 'Департаменти маркетинг', nameEn: null,
          sourceNodeId: 'marketing', parentName: 'Генеральный директор', sortOrder: 1, isActive: true, canRestore: false, usageCount: 1,
          createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
        }] }
      : path === '/api/v1/hr-references/profile' ? {
          id: 1, legalNameRu: 'ЗАО «Телекомм Технолоджи»', legalNameTg: '', legalNameEn: '', shortName: 'TTL',
          legalForm: null, taxId: null, registrationNo: null, addressRu: null, addressTg: null, addressEn: null,
          phone: null, email: null, website: null, logoUrl: null, logoAlt: null, updatedAt: '2026-01-01T00:00:00.000Z',
        }
      : path === '/api/v1/admin-approval-policy' ? { enabled: false }
      : path === '/api/v1/organization-brand' ? { legalNameRu: 'ЗАО «Телекомм Технолоджи»', shortName: 'TTL', logoUrl: null, logoAlt: null }
      : null;
    if (response === null) return route.fulfill({ status: 404, body: `Unmocked ${path}` });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
  });

  await page.goto('/dictionaries');
  const source = page.getByRole('button', { name: 'Перетащить подразделение «Департамент маркетинга»' });
  const destination = page.getByRole('row').filter({ hasText: 'Заместитель генерального директора' }).first();
  await expect(source).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Департамент продаж' })).toHaveCount(0);
  await expect(page.getByText('подразделений', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Развернуть Заместитель генерального директора/ }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Департамент продаж' })).toBeVisible();
  await page.getByRole('button', { name: 'Свернуть всё' }).click();
  await expect(page.locator('.dictionary-hierarchy-table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Развернуть всё' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Департамент продаж' })).toBeVisible();
  await page.getByRole('button', { name: 'Свернуть всё' }).click();
  await page.getByRole('button', { name: /^Развернуть Генеральный директор/ }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Отдел исследований и аналитики' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Развернуть Департамент маркетинга' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Отдел исследований и аналитики' })).toBeVisible();
  await page.getByRole('button', { name: 'Свернуть Департамент маркетинга' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Отдел исследований и аналитики' })).toHaveCount(0);
  await source.scrollIntoViewIfNeeded();
  await destination.scrollIntoViewIfNeeded();
  const sourceBox = await source.boundingBox();
  const destinationBox = await destination.boundingBox();
  if (!sourceBox || !destinationBox) throw new Error('Rows missing boxes');
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(destinationBox.x + 80, destinationBox.y + destinationBox.height / 2, { steps: 20 });
  await page.mouse.up();
  const dialog = page.getByRole('dialog', { name: 'Переместить подразделение' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Новое подчинение')).toHaveValue('deputy');
  expect(writeRequests).toBe(0);
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Переместить подразделение: Департамент маркетинга' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Новое подчинение')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Отмена' }).click();

  await page.locator('.dictionary-select-label select').selectOption('position');
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Добавить элемент' }).getByLabel('Подчинение'))
    .toContainText('Генеральный директор · прямое подчинение');
  expect(writeRequests).toBe(0);
});
