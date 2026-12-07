import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('changed files header totals all files independently of filtering and commit selection', async ({
  page,
}) => {
  await openWorkspace(page);
  const header = page.locator('.changes-select-all');
  const totals = header.locator('.line-counts');
  await expect(header).toContainText('4 changed files');
  await expect(totals.locator('.file-added')).toHaveText('+78');
  await expect(totals.locator('.file-removed')).toHaveText('−10');
  await totals.hover();
  await expect(page.getByRole('tooltip')).toHaveText('78 lines added, 10 lines removed');

  await page.getByRole('textbox', { name: 'Filter changed files' }).fill('README');
  await expect(header).toContainText('1 shown');
  await header.getByRole('checkbox', { name: 'Select all visible files' }).uncheck();
  await expect(totals.locator('.file-added')).toHaveText('+78');
  await expect(totals.locator('.file-removed')).toHaveText('−10');
  await page.getByRole('textbox', { name: 'Filter changed files' }).fill('');
  await page.mouse.move(0, 0);
  const aligned = async () => {
    const summary = (await totals.boundingBox())!;
    const row = (await page.locator('.change-item > .line-counts').first().boundingBox())!;
    expect(summary.x + summary.width).toBeCloseTo(row.x + row.width, 0);
  };
  await aligned();
  // A scrollbar must not move the file counts away from the header total.
  await page.locator('.changes-files').evaluate((element) => {
    element.style.maxHeight = '100px';
  });
  await aligned();
  await page.locator('.changes-files').evaluate((element) => {
    element.style.maxHeight = '';
  });
  await page.screenshot({ path: 'test-results/changed-files-totals.png' });
});
