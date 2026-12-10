import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('a new TSX file has syntax colours on added lines and treats markup as text', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.getByRole('button', { name: 'src/Panel.tsx', exact: true }).click();
  const preview = page.getByRole('region', { name: 'File diff' });
  await expect(preview.locator('.hljs-keyword').first()).toBeVisible();
  await expect(preview.locator('.source-line').first().locator('.line-number')).toHaveText('1');
  await expect(preview.locator('.source-line').first()).toHaveCSS(
    'background-color',
    /^rgba\(46, 160, 67, 0\.1\d*\)$/,
  );
  await expect(preview.locator('.source-line').first().locator('.diff-sign')).toHaveText('+');
  await expect(preview.locator('.hljs-string').first()).toBeVisible();
  await expect(preview.locator('.hljs-tag').first()).toBeVisible();
  await expect(preview.locator('.untracked-preview')).toHaveCSS(
    'background-color',
    'rgb(15, 20, 28)',
  );
  await expect(preview.locator('.source-code')).toHaveCSS('background-color', 'rgb(19, 25, 35)');
  const contentBox = (await preview.locator('.untracked-preview').boundingBox())!;
  const sourceBox = (await preview.locator('.source-code').boundingBox())!;
  expect(sourceBox.height).toBeLessThan(contentBox.height - 100);
  expect(sourceBox.x).toBe(contentBox.x);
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
  await expect(page.getByRole('img', { name: 'New: added.png' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split diff' })).toHaveCount(0);
  await page.getByRole('button', { name: 'modified.png', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Before: modified.png' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'After: modified.png' })).toBeVisible();
  // Dimensions and file size under each side, and the difference below both.
  const preview = page.getByLabel('Image preview');
  await expect(preview.locator('.image-side.removed small')).toHaveText(
    /W: 96px\s*H: 96px\s*Size: \d+ B/,
  );
  await expect(preview.locator('.image-side.added small')).toHaveText(
    /W: 128px\s*H: 96px\s*Size: 2\.\d+ KB/,
  );
  await expect(preview.locator('.image-difference')).toHaveText(/^Diff: \+1\.\d+ KB \(\+\d+%\)$/);
  await page.screenshot({ path: 'test-results/image-sizes.png' });
  // The stacked views keep both images in one frame, scaled alike and top-left aligned.
  const modes = preview.getByRole('group', { name: 'Compare images' });
  await modes.getByRole('button', { name: 'Swipe', exact: true }).click();
  const stack = preview.locator('.image-stack');
  const frame = (await stack.boundingBox())!;
  const [old, next] = await Promise.all(
    ['Before', 'After'].map(async (label) =>
      preview.getByRole('img', { name: `${label}: modified.png` }).boundingBox(),
    ),
  );
  expect(next!.width).toBeCloseTo(frame.width - 2, 0);
  expect(old!.width / next!.width).toBeCloseTo(96 / 128, 2);
  expect(old!.x).toBe(next!.x);
  const slider = preview.getByRole('slider', { name: /Swipe position/ });
  await expect(slider).toHaveValue('50');
  // Clicking the image moves the divider there.
  await stack.click({ position: { x: frame.width / 4, y: frame.height / 2 } });
  await expect(slider).toHaveValue(/^2[45](\.\d)?$/);
  await expect(preview.locator('.image-stack-after')).toHaveCSS(
    'clip-path',
    /inset\(0(px)? 0(px)? 0(px)? 2[45]/,
  );
  await modes.getByRole('button', { name: 'Onion skin', exact: true }).click();
  await preview.getByRole('slider', { name: 'Opacity of the new image' }).fill('20');
  await expect(preview.locator('.image-stack-after')).toHaveCSS('opacity', '0.2');
  await modes.getByRole('button', { name: 'Difference', exact: true }).click();
  await expect(preview.locator('.image-stack-after')).toHaveCSS('mix-blend-mode', 'difference');
  await page.screenshot({ path: 'test-results/image-difference.png' });
  // The choice is remembered on this device for the next image.
  expect(await page.evaluate(() => localStorage.getItem('gitkitten.imageMode'))).toBe('difference');
  await page.getByRole('button', { name: 'unknown.dat', exact: true }).click();
  await expect(page.getByText('Binary file — no text preview available.')).toBeVisible();
});

test('added and deleted files end above the darker area in unified and split views', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'file-status-preview' });
  const preview = page.getByRole('region', { name: 'File diff' });
  for (const [path, kind] of [
    ['added.ts', 'add'],
    ['deleted.ts', 'remove'],
  ] as const) {
    await page.getByRole('button', { name: path, exact: true }).click();
    // A split setting persists when moving between files.
    const unified = preview.getByRole('button', { name: 'Unified diff', exact: true });
    if (await unified.isVisible()) await unified.click();
    await expect(preview.locator(`.diff-line.${kind}`)).toHaveCount(2);
    await expect(preview.locator('.diff-content')).toHaveCSS('background-color', 'rgb(15, 20, 28)');
    await expect(preview.locator('.diff-code')).toHaveCSS('background-color', 'rgb(19, 25, 35)');
    const code = (await preview.locator('.diff-code').boundingBox())!;
    const content = (await preview.locator('.diff-content').boundingBox())!;
    expect(code.height).toBeLessThan(content.height - 100);
    await page.screenshot({ path: `test-results/${path}-unified-ending.png` });
    await preview.getByRole('button', { name: 'Split diff', exact: true }).click();
    await expect(preview.locator(`.diff-cell.${kind}`)).toHaveCount(2);
    expect((await preview.locator('.diff-code').boundingBox())!.height).toBeLessThan(
      content.height - 100,
    );
    await page.screenshot({ path: `test-results/${path}-split-ending.png` });
  }
});

test('a new file shows as many added lines as it counts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await page.getByRole('button', { name: 'src/hooks/useGates.ts', exact: true }).click();
  const preview = page.getByRole('region', { name: 'File diff' });
  await expect(preview).toContainText('+3');
  await expect(preview.locator('.diff-subtitle')).toHaveText(/^New/);
  await expect(preview.locator('.added-source .source-line')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/new-file.png' });
});
