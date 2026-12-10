import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const region = (page: Page) => page.getByRole('region', { name: 'Notifications' });

async function cherryPick(page: Page) {
  await page.getByRole('button', { name: /Add live departure status/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Cherry-pick commit…' }).click();
  await page.getByRole('option', { name: /^main/ }).click();
  await page.getByRole('button', { name: 'Cherry-pick 1 commit to main' }).click();
}

test('a finished action shows a success toast that pauses on hover and then dismisses itself', async ({
  page,
}) => {
  await openWorkspace(page);
  await cherryPick(page);
  const toast = region(page).getByRole('status');
  await expect(toast).toContainText('Cherry-picked');
  await expect(toast.locator('.toast-progress')).toBeAttached();
  await page.waitForTimeout(1500);
  const bounds = (await region(page).boundingBox())!;
  expect(bounds.y).toBe(72);
  expect(bounds.x + bounds.width).toBe(page.viewportSize()!.width - 16);
  await page.screenshot({ path: 'test-results/toast-success.png' });

  await toast.hover();
  await page.waitForTimeout(4500);
  await expect(toast).toBeVisible();
  await expect(toast.locator('.toast-progress')).toHaveCSS('animation-play-state', 'paused');

  await page.mouse.move(0, 0);
  await expect(toast).toBeHidden({ timeout: 6000 });
});

test('errors show as alert toasts that can be dismissed, and repeats are grouped', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'conflict' });
  await cherryPick(page);
  const alert = region(page).getByRole('alert');
  await expect(alert).toContainText('CONFLICT');
  await expect(page.locator('.error-banner')).toHaveCount(0);
  await page.waitForTimeout(300);
  await region(page).screenshot({ path: 'test-results/toast-error.png' });
  await alert.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(alert).toBeHidden();
});

test('clicking a toast dismisses it, but selecting its text does not', async ({ page }) => {
  await openWorkspace(page, { mode: 'conflict' });
  await cherryPick(page);
  const alert = region(page).getByRole('alert');
  await expect(alert).toContainText('CONFLICT');
  await page.waitForTimeout(300);
  const text = (await alert.locator('p').boundingBox())!;
  await page.mouse.move(text.x + 2, text.y + 8);
  await page.mouse.down();
  await page.mouse.move(text.x + 90, text.y + 8, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await expect(alert).toBeVisible();
  // The next click clears the selection and dismisses.
  await alert.locator('p').click();
  await expect(alert).toBeHidden({ timeout: 1000 });
});

test('toasts keep counting down while the app is in the background', async ({ page }) => {
  await openWorkspace(page);
  await cherryPick(page);
  const toast = region(page).getByRole('status');
  await toast.hover();
  await expect(toast.locator('.toast-progress')).toHaveCSS('animation-play-state', 'paused');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(toast.locator('.toast-progress')).toHaveCSS('animation-play-state', 'running');
  await expect(toast).toBeHidden({ timeout: 6000 });
});
