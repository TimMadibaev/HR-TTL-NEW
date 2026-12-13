import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { approvedStructure } from '@ttl-hr/contracts';

const employeeId = [
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000103',
];

const fixtures = {
  '/api/v1/auth/session': {
    user: { id: '00000000-0000-4000-8000-000000000001', email: 'hr@example.invalid', displayName: 'Тестовый кадровик', role: 'hr_admin' },
    csrfToken: 'design-smoke-only',
  },
  '/api/v1/organization-brand': { legalNameRu: 'ЗАО «Телекомм Технолоджи»', shortName: 'TTL', logoUrl: null, logoAlt: null },
  '/api/v1/notifications/unread-count': { count: 0 },
  '/api/v1/organization/tree': approvedStructure,
  '/api/v1/organization/change-requests': { items: [] },
  '/api/v1/staffing': {
    items: [{ id: '00000000-0000-4000-8000-000000000201', code: 'TTL-2026-001', positionId: approvedStructure.roots[0].id,
      positionName: 'Генеральный директор', plannedFte: 1, occupiedFte: 1, vacantFte: 0,
      effectiveFrom: '2026-01-01', effectiveTo: null, status: 'active', isCurrent: true,
      isHead: true, notes: null, createdAt: '2026-01-01T10:00:00.000Z' }],
    totals: { plannedFte: 1, occupiedFte: 1, vacantFte: 0, overstaffedFte: 0 },
  },
  '/api/v1/staffing/change-requests': { items: [] },
  '/api/v1/dashboard': {
    generatedAt: '2026-12-12T10:00:00.000Z',
    scope: 'company',
    metrics: {
      headcount: 12, totalFte: 12, activeSecondaryAppointments: 2, pendingApprovals: 1,
      expiringDocuments: 2, expiringContracts: 1, probationEnding: 1, vacantFte: 3, openTasks: 2,
    },
    actionItems: [],
  },
  '/api/v1/employees': {
    total: 3, limit: 20, offset: 0,
    audit: { currentWithoutPrimary: 0, currentUnassigned: 0, currentPendingPrimary: 0 },
    items: [
      { id: employeeId[0], fullName: 'Иванов Иван Иванович', status: 'active', primaryPositionName: 'Инженер',
        totalFte: 1, secondaryCount: 0, primaryAssignmentState: 'active', photo: null },
      { id: employeeId[1], fullName: 'Петрова Мария Сергеевна', status: 'on_leave', primaryPositionName: 'Бухгалтер',
        totalFte: 1, secondaryCount: 0, primaryAssignmentState: 'active', photo: null },
      { id: employeeId[2], fullName: 'Сидоров Пётр Николаевич', status: 'terminated', primaryPositionName: 'Техник',
        totalFte: 0, secondaryCount: 0, primaryAssignmentState: 'ended', photo: null },
    ],
  },
} as const;

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path === '/api/v1/employees' ? fixtures['/api/v1/employees']
      : fixtures[path as keyof typeof fixtures];
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { message: 'Нет тестовых данных' }) });
  });
});

test('dashboard uses the shared shell and stable responsive metric grid', async ({ page }, testInfo) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Дашборд' })).toBeVisible();
  await expect(page.locator('.dashboard-metric-card')).toHaveCount(9);
  await expect(page.locator('.workspace-topbar')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.getByRole('heading', { name: 'Дополнительные показатели' })).toBeVisible();
  const columns = await page.locator('.dashboard-metrics').first().evaluate((element) =>
    getComputedStyle(element).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(testInfo.project.name === 'mobile-chrome' ? 1 : 3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([]);
  await page.screenshot({ path: 'artifacts/design-dashboard-' + testInfo.project.name + '.png', fullPage: true });
  await page.getByRole('link', { name: 'Открыть поиск сотрудников' }).click();
  await expect(page.locator('#employee-search')).toBeFocused();
});

test('employee directory shows distinct semantic statuses', async ({ page }, testInfo) => {
  await page.goto('/employees');
  await expect(page.getByRole('heading', { level: 1, name: 'Сотрудники' })).toBeVisible();
  await expect(page.locator('.employee-status-active')).toHaveText('Действующий');
  await expect(page.locator('.employee-status-on_leave')).toHaveText('В отпуске');
  await expect(page.locator('.employee-status-terminated')).toHaveText('Уволен');
  const colors = await page.locator('.employee-status').evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).backgroundColor));
  expect(new Set(colors).size).toBe(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([]);
  await page.screenshot({ path: 'artifacts/design-employees-' + testInfo.project.name + '.png', fullPage: true });
});

test('structure uses the same navigation and readable tree layout', async ({ page }, testInfo) => {
  await page.goto('/structure');
  await expect(page.getByRole('heading', { level: 1, name: 'Структура компании' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Открыть поиск сотрудников' })).toBeVisible();
  await expect(page.locator('.workspace-topbar').getByRole('link', { name: 'Уведомления' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Структура компании' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toEqual([]);
  await page.screenshot({ path: 'artifacts/design-structure-' + testInfo.project.name + '.png', fullPage: true });
});

test('main workspace layouts remain inside the page at intermediate widths', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chrome');
  for (const width of [720, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/dashboard', '/employees', '/structure']) {
      await page.goto(route);
      await expect(page.locator('.workspace-topbar')).toBeVisible();
      const horizontalOverflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - innerWidth,
        elements: Array.from(document.querySelectorAll('body *')).filter((node) => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map((node) => ({ tag: node.tagName, className: node.className instanceof SVGAnimatedString ? node.className.baseVal : node.className, right: Math.round(node.getBoundingClientRect().right) })),
      }));
      expect(horizontalOverflow.page, `${route} at ${width}px: ${JSON.stringify(horizontalOverflow.elements)}`).toBeLessThanOrEqual(0);
    }
  }
});

test('all operational and HR admin workspaces keep the shared visual frame', async ({ page }, testInfo) => {
  const routes = [
    '/dashboard', '/employees', '/employees/new', '/structure', '/staffing',
    '/approvals', '/dictionaries', '/birthdays', '/notifications', '/reports',
    '/imports', '/print-jobs',
  ];
  for (const route of routes) {
    await page.goto(route);
    await expect(page.locator('.workspace-topbar'), route).toBeVisible();
    await expect(page.locator('.workspace-content'), route).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, `${route} at ${testInfo.project.name}`).toBeLessThanOrEqual(0);
  }
  for (const route of ['/staffing', '/dictionaries']) {
    await page.goto(route);
    if (route === '/staffing') await expect(page.getByRole('cell', { name: 'TTL-2026-001', exact: true })).toBeVisible();
    await page.screenshot({ path: `artifacts/design-${route.slice(1)}-${testInfo.project.name}.png`, fullPage: true });
  }
});

test('system administration and detail routes use the same frame', async ({ page }, testInfo) => {
  await page.route('**/api/v1/auth/session', async (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...fixtures['/api/v1/auth/session'], user: { ...fixtures['/api/v1/auth/session'].user, role: 'platform_admin' } }),
  }));
  const routes = [
    '/users', '/users?tab=access', '/access', '/operations', '/break-glass',
    `/employees/${employeeId[0]}`, `/approvals/${employeeId[0]}`,
  ];
  for (const route of routes) {
    await page.goto(route);
    await expect(page.locator('.workspace-topbar'), route).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${route} at ${testInfo.project.name}`).toBeLessThanOrEqual(0);
  }
});
