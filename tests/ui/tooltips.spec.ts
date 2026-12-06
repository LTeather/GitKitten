import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('controls show a styled tooltip instead of the native one', async ({ page }) => {
  await openWorkspace(page);
  const refresh = page.getByRole('button', { name: 'Refresh repository', exact: true });
  await refresh.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText('Refresh repository');
  await expect(tooltip).toHaveClass(/visible/);
  await expect(refresh).not.toHaveAttribute('title');
  await expect(refresh).toHaveAccessibleName('Refresh repository');
  await expect(refresh).toHaveAccessibleDescription('Refresh repository');
  await page.screenshot({ path: 'test-results/tooltip.png', clip: await tooltipArea(page) });

  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
  await expect(refresh).not.toHaveAttribute('title');
  await expect(refresh).toHaveAttribute('data-tooltip', 'Refresh repository');
});

test('keyboard focus shows the tooltip and Escape hides it', async ({ page }) => {
  await openWorkspace(page);
  const refresh = page.getByRole('button', { name: 'Refresh repository', exact: true });
  await refresh.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tooltip')).toHaveText('Refresh repository');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
});

async function tooltipArea(page: import('@playwright/test').Page) {
  const box = (await page.getByRole('tooltip').boundingBox())!;
  return { x: box.x - 60, y: box.y - 20, width: box.width + 120, height: box.height + 70 };
}

test('file type and status icons explain themselves on hover', async ({ page }) => {
  await openWorkspace(page);
  const row = page.locator('.change-item', { hasText: 'README.md' });
  await expect(row.locator('.file-icon img')).toBeVisible({ timeout: 20_000 });
  await row.locator('.file-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Readme file');
  await row.locator('.change-status').hover();
  await expect(page.getByRole('tooltip')).toHaveText(/Modified|Added|Untracked/);

  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await page.locator('.historical-file .change-status').first().hover();
  await expect(page.getByRole('tooltip')).toHaveText('Modified');
  await page.screenshot({
    path: 'test-results/status-tooltip.png',
    clip: { x: 1100, y: 470, width: 340, height: 80 },
  });
});

test('nested icon tooltips never inherit a native filename tooltip, including after re-render', async ({
  page,
}) => {
  await openWorkspace(page);
  const row = page.locator('.change-item', { hasText: 'src/components/FlightBoard.tsx' });
  const icon = row.locator('.file-icon');
  await expect(icon.locator('img')).toBeVisible({ timeout: 20_000 });
  await icon.hover();
  await expect(page.getByRole('tooltip')).toHaveText('React TypeScript file');
  await expect(page.locator('[title], svg title')).toHaveCount(0);
  // Moving across an icon's descendants must keep the icon's tooltip selected.
  await icon.locator('img').dispatchEvent('pointerover', { pointerType: 'mouse' });
  await expect(page.getByRole('tooltip')).toHaveText('React TypeScript file');
  await page.getByRole('textbox', { name: 'Find a commit' }).fill('flight');
  await expect(page.locator('[title], svg title')).toHaveCount(0);
  await icon.hover();
  await expect(page.getByRole('tooltip')).toHaveText('React TypeScript file');
  await expect(page.getByRole('tooltip')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/nested-custom-tooltip.png' });
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toBeHidden();
  await expect(page.locator('[title], svg title')).toHaveCount(0);
});

test('diff controls and disabled menu explanations use only custom tooltips', async ({ page }) => {
  await openWorkspace(page);
  await page.locator('.change-item .change-file').first().click();
  const toggle = page.getByRole('button', { name: 'Split diff', exact: true });
  await toggle.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Split diff');
  await toggle.click();
  await page.mouse.move(0, 0);
  await page.getByRole('button', { name: 'Unified diff', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Unified diff');
  await expect(page.locator('[title], svg title')).toHaveCount(0);
  await page.locator('.change-item', { hasText: 'README.md' }).click({ button: 'right' });
  await page
    .getByRole('menuitem', { name: 'Ignore folder (add to .gitignore)', exact: true })
    .hover();
  await expect(page.getByRole('tooltip')).toHaveText('This file is in the repository root.');
  await expect(page.locator('[title], svg title')).toHaveCount(0);
});

test('an icon hovered before its type is known explains itself once it is', async ({ page }) => {
  let load = () => {};
  const ready = new Promise<void>((resolve) => (load = resolve));
  await page.route(/gitkitten-file-icons/, async (route) => {
    await ready;
    await route.continue();
  });
  await openWorkspace(page);
  const icon = page.locator('.change-item', { hasText: 'README.md' }).locator('.file-icon');
  await icon.hover();
  await expect(icon).not.toHaveAttribute('data-tooltip');
  load();
  await expect(page.getByRole('tooltip')).toHaveText('Readme file');
});
