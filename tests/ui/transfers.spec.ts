import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const fixture = (page: Page, run: string, ...args: unknown[]) =>
  page.evaluate(([run, args]) => (window as any).__gitkittenTest[run as string](...(args as [])), [
    run,
    args,
  ] as const);

test('a push shows how far it is and can be cancelled', async ({ page }) => {
  await openWorkspace(page, { ahead: 2, behind: 0, syncDelay: 60_000 });
  const sync = page.locator('.sync-primary');
  await sync.click();
  const bar = page.getByRole('progressbar', { name: 'Pushing' });
  await expect(bar).not.toHaveAttribute('aria-valuenow');
  await expect(bar).toHaveClass(/waiting/);
  await fixture(page, 'emitProgress', '/projects/dog', 'Writing objects', 90);
  await fixture(page, 'emitProgress', '/projects/cat', 'Writing objects', 45);
  await expect(sync).toContainText('Writing objects 45%');
  await expect(bar).toHaveAttribute('aria-valuenow', '45');
  await expect(bar).not.toHaveClass(/waiting/);
  await expect(page.getByLabel('Sync options')).toBeHidden();
  await page.screenshot({
    path: 'test-results/push-cancel.png',
    clip: { x: 0, y: 0, width: 1100, height: 60 },
  });
  await page.getByRole('button', { name: 'Cancel push' }).click();
  await expect(page.getByText('Push cancelled.')).toBeVisible();
  await expect(bar).toHaveCount(0);
  // Nothing was pushed, and pushing again is possible.
  await expect(sync).toContainText('Push origin');
  await expect(sync).toBeEnabled();
  await expect(page.getByLabel('Sync options')).toBeVisible();
});

test('a cancel that comes too late lets the pull finish', async ({ page }) => {
  await openWorkspace(page, { ahead: 0, behind: 2, syncDelay: 1500 });
  await page.locator('.sync-primary').click();
  await page.evaluate(() => ((window as any).__gitkittenTest.cancelTransfer = null));
  await page.getByRole('button', { name: 'Cancel pull' }).click();
  await expect(page.getByText('Too late to cancel')).toBeVisible();
  await expect(page.locator('.sync-primary')).toContainText('Fetch origin');
  await expect(page.getByText('Pull cancelled.')).toHaveCount(0);
});

async function startClone(page: Page, options: Record<string, unknown>) {
  await openWorkspace(page, options);
  await page.locator('.repo-picker summary').click();
  await page.getByRole('button', { name: 'Clone repository…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clone a repository' });
  await dialog
    .getByRole('textbox', { name: 'Repository URL' })
    .fill('https://github.com/kitten/dog.git');
  await dialog.getByRole('textbox', { name: 'Local path' }).fill('/projects/dog');
  await dialog.getByRole('button', { name: 'Clone', exact: true }).click();
  return dialog;
}

test('a clone shows its progress and can be cancelled', async ({ page }) => {
  const dialog = await startClone(page, { syncDelay: 60_000 });
  await expect(dialog).toContainText('Connecting…');
  await fixture(page, 'emitProgress', '/projects/dog', 'Receiving objects', 30);
  await expect(dialog).toContainText('Receiving objects 30%');
  await expect(dialog).toContainText('1 MiB | 2 MiB/s');
  await page.screenshot({ path: 'test-results/clone-progress.png' });
  // Only the button stops a clone, not a stray Escape.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel clone' }).click();
  await expect(page.getByText('Clone cancelled.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Clone', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
});

test('a clone opens even when a submodule could not be downloaded', async ({ page }) => {
  const dialog = await startClone(page, {
    submoduleError: 'Cloning into toys\nfatal: repository not found',
  });
  await expect(dialog).toBeHidden();
  await expect(page.locator('.repo-picker summary')).toContainText('dog');
  await expect(
    page.getByText('some submodules could not be downloaded: fatal: repository not found'),
  ).toBeVisible();
});
