import { expect, test, type Page } from '@playwright/test';
import { settled } from './choice';
import { openWorkspace } from './workspace';

/** The theme, once light and dark have faded into each other: clicks miss meanwhile. */
async function expectTheme(page: Page, theme: 'light' | 'dark') {
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator(':root:active-view-transition')).toHaveCount(0);
}

test('appearance follows system, saves immediately and survives reload without saving draft Git edits', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openWorkspace(page);
  await expectTheme(page, 'light');
  // The icon map is a lazy chunk with hundreds of SVG imports. A cold Vite
  // server can take longer than the default assertion timeout to compile it.
  await expect(page.locator('.file-icon img').first()).toBeVisible({ timeout: 15000 });
  for (const icon of await page.locator('.file-icon').all()) {
    await expect(icon.locator('img:visible')).toHaveCount(1);
    await expect(icon.locator('img')).toHaveJSProperty('complete', true);
    await expect(icon.locator('img')).not.toHaveJSProperty('naturalWidth', 0);
  }
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.settings-collapsible > summary h3 > svg')).toHaveCount(8);
  await expect(dialog.getByRole('button', { name: 'Theme: System' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectTheme(page, 'dark');
  await dialog.locator('summary', { hasText: 'Git executable' }).click();
  await dialog.getByLabel('Git executable', { exact: true }).fill('unfinished-git');
  await settled(dialog.getByLabel('Git executable', { exact: true }));
  await dialog.getByRole('button', { name: /^Theme:/ }).click();
  await dialog.getByRole('menuitemradio', { name: 'Light', exact: true }).click();
  await expect(dialog.getByText('Appearance saved.', { exact: true })).toBeVisible();
  await expectTheme(page, 'light');
  await dialog.getByRole('button', { name: 'Accent colour: Default' }).click();
  await page.screenshot({ path: 'test-results/appearance-light-menu.png' });
  await dialog.getByRole('menuitemradio', { name: 'White', exact: true }).click();
  await expect(dialog.getByText('Appearance saved.', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Git executable', { exact: true })).toHaveValue('unfinished-git');
  expect(await page.evaluate(() => (window as any).__gitkittenTest.settings.gitExecutable)).toBe(
    'git',
  );
  await page.reload();
  await expectTheme(page, 'light');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Accent colour: White' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/appearance-light-white.png' });
});

test('accent menu supports keyboard, custom hex, reset and save failure rollback', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Theme:/ }).click();
  await dialog.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
  await expect(dialog.getByText('Appearance saved.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Accent colour: Default' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const custom = dialog.getByLabel('Custom accent colour', { exact: true });
  await custom.fill('#12');
  await expect(custom).toHaveAttribute('aria-invalid', 'true');
  await custom.fill('#123456');
  await expect(dialog.getByRole('button', { name: 'Accent colour: Custom' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Accent colour: Custom' }).click();
  await dialog.getByRole('menuitemradio', { name: 'Default', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Accent colour: Default' })).toBeEnabled();
  await page.evaluate(() => {
    (window as any).__gitkittenTest.saveSettingsError = true;
  });
  await dialog.getByRole('button', { name: /^Theme:/ }).click();
  await dialog.getByRole('menuitemradio', { name: 'Light', exact: true }).click();
  await expect(dialog.getByText('Appearance could not be saved.', { exact: true })).toBeVisible();
  await expectTheme(page, 'dark');
  await expect(dialog.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
  const theme = dialog.getByRole('button', { name: 'Theme: Dark' });
  const accent = dialog.getByRole('button', { name: 'Accent colour: Default' });
  const themeBounds = (await theme.boundingBox())!;
  const accentBounds = (await accent.boundingBox())!;
  expect(themeBounds.x).toBe(accentBounds.x);
  expect(themeBounds.width).toBe(accentBounds.width);
  expect(themeBounds.x).toBeGreaterThan((await dialog.boundingBox())!.x + 300);
  await theme.click();
  await page.screenshot({ path: 'test-results/appearance-dark-theme-menu.png' });
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('menu', { name: 'Theme', exact: true })).toBeHidden();
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'test-results/appearance-dark.png' });
  await theme.dispatchEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
