import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('sidebar sections collapse and expand, and stay collapsed after reload', async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  const tags = page.getByRole('button', { name: /^TAGS/ });
  const tag = page.getByRole('button', { name: 'v0.8.0', exact: true });
  await expect(tags).toHaveAttribute('aria-expanded', 'true');
  await expect(tag).toBeVisible();

  await tags.click();
  await expect(tags).toHaveAttribute('aria-expanded', 'false');
  await expect(tag).toBeHidden();
  await expect(page.getByRole('button', { name: 'Create tag at HEAD' })).toBeVisible();

  const stashes = page.getByRole('button', { name: /^STASHES/ });
  await stashes.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('WIP: a quieter terminal')).toBeHidden();
  await page.screenshot({
    path: 'test-results/sidebar-collapsed.png',
    clip: { x: 0, y: 260, width: 240, height: 320 },
  });

  // A new window shares storage, so the collapsed sections are remembered.
  const next = await page.context().newPage();
  await openWorkspace(next);
  await next.getByRole('tab', { name: 'Repository', exact: true }).click();
  const nextTags = next.getByRole('button', { name: /^TAGS/ });
  await expect(nextTags).toHaveAttribute('aria-expanded', 'false');
  await nextTags.click();
  await expect(next.getByRole('button', { name: 'v0.8.0', exact: true })).toBeVisible();
});
