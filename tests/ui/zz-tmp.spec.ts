import { test } from '@playwright/test';
test('repro', async ({ page }) => {
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  const title = page.locator('.history-title h2');
  const log = async (s: string) => { await page.waitForTimeout(2500); console.log(s, '| title:', await title.textContent(), '| branch:', await page.locator('.branch-picker summary strong').textContent(), '| dialogs:', await page.getByRole('dialog').allTextContents(), '| rows', await page.locator('.commit-row').count()); };
  const sw = async (b: string) => {
    await page.getByLabel('Current branch', { exact: true }).click();
    await page.getByRole('listbox', { name: 'Branches', exact: true }).getByRole('option', { name: b, exact: true }).click();
    await page.waitForTimeout(600);
    const go = page.getByRole('button', { name: 'Switch branch', exact: true });
    if (await go.count()) await go.click();
    await log('switch ' + b);
  };
  await log('start');
  await sw('fix/passenger-routing'); await sw('main');
  await page.getByLabel('Current branch', { exact: true }).click();
  await page.getByRole('button', { name: /^Choose a branch to merge into/ }).click();
  await page.getByRole('dialog').getByRole('option', { name: 'fix/passenger-routing', exact: true }).click();
  await page.getByRole('button', { name: /^Merge fix/ }).click();
  await log('merged');
  await sw('fix/passenger-routing'); await sw('main'); await sw('feature/flight-board'); await sw('fix/passenger-routing');
  await page.screenshot({ path: 'test-results/tmp.png' });
});
