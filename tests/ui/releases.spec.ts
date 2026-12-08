import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);

async function openReleases(page: Page) {
  await openWorkspace(page);
  await page.keyboard.press('Control+7');
  await expect(page.getByRole('button', { name: 'First flight' })).toBeVisible();
}

test('drafts a release, publishes it and offers no deletion afterwards', async ({ page }) => {
  await openReleases(page);
  await page.getByRole('button', { name: 'New release' }).click();
  const form = page.getByRole('form', { name: 'New release' });
  await form.getByRole('textbox', { name: 'Tag' }).fill('v0.2.0');
  await expect(form).toContainText('Publishing creates the tag v0.2.0 on GitHub');
  await form.getByRole('button', { name: 'Generate notes' }).click();
  await expect(form.getByRole('textbox', { name: 'Release notes' })).toHaveValue('* Generated');
  await form.getByRole('button', { name: 'Save draft' }).click();
  const detail = page.getByLabel('Release v0.2.0');
  await expect(detail.locator('.pr-state')).toHaveText('Draft');
  await expect(detail.getByRole('button', { name: 'Delete draft…' })).toBeVisible();

  await detail.getByRole('button', { name: 'Edit or publish…' }).click();
  const edit = page.getByRole('form', { name: 'Edit release' });
  await expect(edit).toContainText('Publishing creates the tag');
  await edit.getByRole('button', { name: 'Publish release' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Published');
  await expect(detail.getByRole('button', { name: 'Delete draft…' })).toHaveCount(0);

  const [notes, draft, published] = await state(page, 'releaseWrites');
  expect(notes).toMatchObject({ action: 'notes', tag: 'v0.2.0' });
  expect(draft).toMatchObject({ action: 'create', release: { tag: 'v0.2.0', draft: true } });
  expect(draft.release.target).toBeTruthy();
  expect(draft.release).not.toHaveProperty('latest');
  expect(published).toMatchObject({
    action: 'edit',
    id: 2,
    release: { draft: false, latest: true },
  });
});

test('refuses a tag that was never pushed, and uses one GitHub has', async ({ page }) => {
  await openReleases(page);
  await page.getByRole('button', { name: 'New release' }).click();
  const form = page.getByRole('form', { name: 'New release' });
  const tag = form.getByRole('textbox', { name: 'Tag' });
  const publish = form.getByRole('button', { name: 'Publish release' });
  await tag.fill('v0.8.0');
  await expect(form).toContainText('v0.8.0 is only on this computer');
  await expect(publish).toBeDisabled();
  await tag.fill('not a tag');
  await expect(form).toContainText('Use a name without spaces');
  await expect(publish).toBeDisabled();
  await page.evaluate(() => (window as any).__gitkittenTest.remoteTags.push('v0.8.0'));
  await tag.fill('v0.8.0');
  await expect(form).toContainText('GitHub has this tag');
  await publish.click();
  await expect(page.getByLabel('Release v0.8.0')).toBeVisible();
  const [write] = await state(page, 'releaseWrites');
  expect(write.release).not.toHaveProperty('target');
});

test('deletes a draft only after confirmation', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    const [release] = (window as any).__gitkittenTest.releases;
    Object.assign(release, { draft: true, published_at: null });
  });
  await page.keyboard.press('Control+7');
  await page.getByRole('button', { name: 'First flight' }).click();
  const detail = page.getByLabel('Release v0.1.0');
  await detail.getByRole('button', { name: 'Delete draft…' }).click();
  expect(await state(page, 'releaseWrites')).toEqual([]);
  await detail.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('No releases yet.')).toBeVisible();
  expect(await state(page, 'releaseWrites')).toEqual([{ action: 'delete_draft', id: 1 }]);
});
