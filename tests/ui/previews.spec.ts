import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('TSX preview has syntax colours on a neutral background and treats markup as text', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.getByRole('button', { name: 'src/Panel.tsx', exact: true }).click();
  const preview = page.getByRole('region', { name: 'File diff' });
  await expect(preview.locator('.hljs-keyword').first()).toBeVisible();
  await expect(preview.locator('.source-line').first().locator('.line-number')).toHaveText('1');
  await expect(preview.locator('.hljs-string').first()).toBeVisible();
  await expect(preview.locator('.hljs-tag').first()).toBeVisible();
  await expect(preview.locator('.untracked-preview')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await expect(preview.locator('.untracked-preview')).toContainText(
    '<img src=x onerror="doNotExecute()">',
  );
  await expect(preview.locator('.syntax-code img')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/gitkitten-syntax-preview.png' });
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  // Added lines get a light green tint, keeping syntax colours readable on top.
  const addedTint = /^rgba\(46, 160, 67, 0\.1\d*\)$/;
  await expect(preview.locator('.diff-line.add')).toHaveCSS('background-color', addedTint);
  await expect(preview.locator('.diff-line.add .hljs-keyword')).toBeVisible();
  // Git's file header and a lone @@ line are hidden; the line numbers say enough.
  await expect(preview).not.toContainText('diff --git');
  await expect(preview).not.toContainText('+++ b/Settings.tsx');
  await expect(preview).not.toContainText('@@');
  await page.getByRole('button', { name: 'Split diff' }).click();
  await expect(preview.locator('.diff-cell.add .hljs-keyword')).toBeVisible();
  await expect(preview.locator('.diff-cell.add')).toHaveCSS('background-color', addedTint);
});

test('added and changed images render while unsupported binary files stay readable', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'image-preview' });
  await page.getByRole('button', { name: 'added.png', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Added: added.png' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split diff' })).toHaveCount(0);
  await page.getByRole('button', { name: 'modified.png', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Before: modified.png' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'After: modified.png' })).toBeVisible();
  await page.getByRole('button', { name: 'unknown.dat', exact: true }).click();
  await expect(page.getByText('Binary file — no text preview available.')).toBeVisible();
});
