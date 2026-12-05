import { expect, test } from '@playwright/test';

test('login follows the reference layout and keeps password and 2FA controls usable', async ({ page }, testInfo) => {
  await page.route('**/api/v1/organization-brand', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    legalNameRu: 'ЗАО «Телекомм Технолоджи»', shortName: 'TTL', logoUrl: null, logoAlt: null,
  }) }));
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Единая кадровая система' })).toBeVisible();
  await expect(page.getByText(`ЗАО «ТТЛ» © ${new Date().getFullYear()}`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Доступ к системе' })).toBeVisible();
  await expect(page.getByLabel('Рабочая почта')).toBeVisible();
  await expect(page.getByLabel('Пароль', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Показать пароль' }).click();
  await expect(page.getByLabel('Пароль', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Скрыть пароль' }).click();
  await expect(page.getByLabel('Код 2FA если включён')).not.toHaveAttribute('required', '');
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(horizontalOverflow).toBe(false);
  await page.screenshot({ path: `artifacts/login-${testInfo.project.name}.png`, fullPage: true });
});
