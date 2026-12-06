import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

for (const colorScheme of ['dark', 'light'] as const) {
  test(`commit description has a distinct panel without changing text size in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    const body =
      'Keep repository status visible beneath the main content.\n\nPreserve branch and sync information when switching to a file diff.';
    await openWorkspace(page, { commitMessage: `Fixture commit\n\n${body}` });
    await page.getByRole('button', { name: /Add live departure status/ }).click();
    const description = page.getByRole('region', { name: 'Commit description' });
    await expect(
      description.getByRole('heading', { name: 'Description', exact: true }),
    ).toBeVisible();
    await expect(description.locator('.commit-body')).toHaveText(body);
    await expect(description.locator('.commit-body')).toHaveCSS('font-size', '11px');
    await expect(description).toHaveCSS('border-left-width', '2px');
    await page
      .locator('.commit-inspector')
      .screenshot({ path: `test-results/description-${colorScheme}.png` });
  });
}

test('a commit without a description has no empty panel', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await expect(page.locator('.commit-inspector .section-heading b')).toHaveText('1');
  await expect(page.getByRole('region', { name: 'Commit description' })).toHaveCount(0);
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`committed files fill a matching background area in ${colorScheme} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openWorkspace(page);
    // The colour is read once, so the theme must already be in place.
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    const background = await page
      .locator('.changes-files')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.getByRole('button', { name: /Add live departure status/ }).click();
    const files = page.getByRole('region', { name: 'Committed files' });
    const row = files.locator('.historical-file');
    await expect(row).toBeVisible();
    await expect(files).toHaveCSS('background-color', background);
    const bounds = (await files.boundingBox())!;
    const sidebar = (await page.locator('.repository-sidebar').boundingBox())!;
    expect(bounds.y + bounds.height).toBeCloseTo(sidebar.y + sidebar.height, 0);
    expect(bounds.height).toBeGreaterThan((await row.boundingBox())!.height + 100);
    await page.screenshot({ path: `test-results/committed-files-${colorScheme}.png` });
    await row.click();
    await expect(page.getByRole('region', { name: 'File diff' })).toBeVisible();
  });
}

test('long descriptions are clamped until expanded, with hard wraps joined', async ({ page }) => {
  const wrapped = Array.from(
    { length: 6 },
    (_, i) =>
      `Paragraph ${i + 1} explains a change in enough detail that\nGit wrapped it at about seventy-two characters\nacross several short lines.`,
  ).join('\n\n');
  await openWorkspace(page, {
    commitMessage: `Fixture commit\n\n${wrapped}\n\n- first item\n- second item`,
  });
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const description = page.getByRole('region', { name: 'Commit description' });
  const body = description.locator('.commit-body');
  // Hard-wrapped lines become one flowing paragraph; list items keep their lines.
  await expect(body).toContainText(
    'detail that Git wrapped it at about seventy-two characters across',
  );
  expect(await body.evaluate((element) => element.textContent)).toContain(
    '- first item\n- second item',
  );

  const toggle = description.getByRole('button', { name: 'Show more' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const collapsed = (await body.boundingBox())!.height;
  await toggle.click();
  await expect(description.getByRole('button', { name: 'Show less' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect((await body.boundingBox())!.height).toBeGreaterThan(collapsed * 2);
  await page
    .locator('.commit-inspector')
    .screenshot({ path: 'test-results/description-expanded.png' });
  await description.getByRole('button', { name: 'Show less' }).click();
  expect((await body.boundingBox())!.height).toBeCloseTo(collapsed, 0);
});

test('short descriptions have no expand toggle', async ({ page }) => {
  await openWorkspace(page, { commitMessage: 'Fixture commit\n\nOne short line.' });
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  const description = page.getByRole('region', { name: 'Commit description' });
  await expect(description).toContainText('One short line.');
  await expect(description.getByRole('button')).toHaveCount(0);
});
