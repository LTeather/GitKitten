import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('changed files, commit details and the diff header show lines changed', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openWorkspace(page);
  const row = page.locator('.change-item', { hasText: 'FlightBoard.tsx' });
  await expect(row.locator('.line-counts')).toHaveText('+24−6');
  await row.locator('.change-file').click();
  await expect(page.locator('.diff-heading .line-counts')).toHaveText('+24−6');
  await page.locator('.change-item', { hasText: 'README.md' }).locator('.line-counts').hover();
  await expect(page.getByRole('tooltip')).toHaveText('4 lines added, 1 line removed');
  await row.hover();
  await page.screenshot({
    path: 'test-results/line-counts-changes.png',
    clip: { x: 1100, y: 270, width: 340, height: 150 },
  });

  await page.getByRole('button', { name: 'Close diff', exact: true }).click();
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const inspector = page.locator('.commit-inspector');
  await expect(inspector.locator('.historical-file .line-counts')).toHaveText('+12−3');
  await expect(inspector.locator('.section-heading .line-counts')).toHaveText('+12−3');
  await inspector.locator('.historical-file').click();
  await expect(page.locator('.diff-heading .line-counts')).toHaveText('+12−3');
  await expect(page.locator('.diff-heading .line-counts .file-added')).toHaveCSS(
    'color',
    'rgb(140, 198, 169)',
  );
  await page.screenshot({
    path: 'test-results/line-counts-commit.png',
    clip: { x: 240, y: 550, width: 300, height: 50 },
  });
});
