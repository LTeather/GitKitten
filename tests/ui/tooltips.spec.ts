import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('titled controls show a styled tooltip instead of the native one', async ({ page }) => {
  await openWorkspace(page);
  const discard = page.locator('.change-item').first().locator('.discard-file');
  await discard.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText('Discard unstaged changes');
  await expect(tooltip).toHaveClass(/visible/);
  await expect(discard).not.toHaveAttribute('title');
  await expect(discard).toHaveAccessibleName('Discard unstaged changes');
  await expect(discard).toHaveAccessibleDescription('Discard unstaged changes');
  await page.screenshot({ path: 'test-results/tooltip.png', clip: await tooltipArea(page) });

  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
  await expect(discard).toHaveAttribute('title', 'Discard unstaged changes');
});

test('keyboard focus shows the tooltip and Escape hides it', async ({ page }) => {
  await openWorkspace(page);
  const discard = page.locator('.change-item').first().locator('.discard-file');
  await discard.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tooltip')).toHaveText('Discard unstaged changes');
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
