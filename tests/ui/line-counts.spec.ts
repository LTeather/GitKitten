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

test('the whole row of a changed file opens it, apart from its checkbox', async ({ page }) => {
  await openWorkspace(page);
  const row = (name: string) => page.locator('.change-item', { hasText: name });
  const board = row('FlightBoard.tsx');
  const readme = row('README.md');
  // The row lights up as one, wherever the pointer is on it.
  const clear = 'rgba(0, 0, 0, 0)';
  for (const part of ['.line-counts', '.change-file']) {
    await board.locator(part).hover();
    await expect(board).not.toHaveCSS('background-color', clear);
    await expect(board.locator('.change-file')).toHaveCSS('background-color', clear);
  }
  await page.locator('.changes-files').screenshot({ path: 'test-results/change-row-hover.png' });
  await board.getByRole('checkbox').click();
  await expect(board).not.toHaveClass(/active/);
  await board.locator('.line-counts').click();
  await expect(board).toHaveClass(/active/);
  await expect(page.locator('.diff-heading')).toContainText('FlightBoard.tsx');
  await readme.locator('.change-status').click();
  await expect(readme).toHaveClass(/active/);
  await expect(page.locator('.diff-heading')).toContainText('README.md');
  await expect(readme.locator('.change-file')).toBeFocused();
  // Ctrl-click adds to the selection from here too.
  await board.locator('.line-counts').click({ modifiers: ['Control'] });
  await expect(page.locator('.change-item.row-selected')).toHaveCount(2);
});
