import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';
import { openWorkspace } from './workspace';

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);
async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}

test('asks before closing while Git is working', async ({ page }) => {
  await openWorkspace(page);
  const block = (running: string[]) =>
    page.evaluate((running) => (window as any).__gitkittenTest.emitQuit(running), running);
  const dialog = page.getByRole('dialog', { name: 'Git is still working' });

  await block(['push', 'commit_selected']);
  await expect(dialog).toContainText('interrupt the push and commit');
  await page.screenshot({ path: 'test-results/quit-dialog.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await block(['push']);
  await dialog.getByRole('button', { name: 'Close when finished' }).click();
  await expect(page.getByText('GitKitten will close when Git is done.')).toBeVisible();

  await block(['push']);
  await dialog.getByRole('button', { name: 'Close anyway' }).click();
  expect(await state(page, 'quitAnswers')).toEqual(['stay', 'finished', 'now']);

  // Nothing is left to ask once the work is done.
  await block(['push']);
  await expect(dialog).toBeVisible();
  await page.evaluate(() => (window as any).__gitkittenTest.emitIdle());
  await expect(dialog).toHaveCount(0);
});

test('skips commit hooks for one commit', async ({ page }) => {
  await openWorkspace(page);
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  const toggle = page.getByRole('button', { name: 'Skip commit hooks' });
  const commit = page.getByRole('button', { name: /^Commit \d+ files? to / });
  const boxes = page.locator('.changes-select-all input');
  await boxes.check();
  await summary.fill('Work in progress');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/This commit skips/)).toBeVisible();
  await commit.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(/This commit skips/)).toHaveCount(0);
  const [first] = await state(page, 'mutations');
  expect(first).toMatchObject({ action: 'commit_selected', skipHooks: true });
});

test('suggests issues and people while typing a message', async ({ page }) => {
  await openSample(page);
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  await summary.click();
  await summary.pressSequentially('Fix #');
  const issues = page.getByRole('listbox', { name: 'Issues and pull requests' });
  await expect(issues.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: 'test-results/suggestions.png' });
  await summary.pressSequentially('12');
  await expect(issues).toHaveCount(0);
  await summary.fill('');
  await summary.pressSequentially('Fix #flick');
  await expect(issues.getByRole('option')).toHaveText(['#12Departure board flickers at midnight']);
  await page.keyboard.press('Enter');
  await expect(summary).toHaveValue('Fix #12 ');
  await summary.pressSequentially('now');
  await expect(summary).toHaveValue('Fix #12 now');

  const description = page.getByRole('textbox', { name: 'Commit description' });
  await description.click();
  await description.pressSequentially('Thanks @');
  const people = page.getByRole('listbox', { name: 'People' });
  await people.getByRole('option', { name: '@tabby-reviewer' }).click();
  await expect(description).toHaveValue('Thanks @tabby-reviewer ');
  await expect(description).toBeFocused();

  // Escape closes the list and leaves what was typed.
  await description.pressSequentially('@');
  await expect(people).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(people).toHaveCount(0);
  await description.pressSequentially('cal');
  await expect(people).toHaveCount(0);
  await expect(description).toHaveValue('Thanks @tabby-reviewer @cal');
});

test('comments on a closed pull request', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.getByRole('button', { name: 'Try a night-time terminal', exact: true }).click();
  const detail = page.getByLabel('Pull request #13');
  await detail.getByRole('button', { name: 'Close pull request' }).click();
  await expect(page.getByText('Closed #13 without merging.')).toBeVisible();
  await chooseChoice(page.getByRole('button', { name: 'Show pull requests' }), 'pulls_closed');
  await page.getByRole('button', { name: 'Try a night-time terminal', exact: true }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Closed');
  await expect(detail.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  const send = detail.getByRole('button', { name: 'Comment', exact: true });
  await expect(send).toBeDisabled();
  await detail.getByRole('textbox', { name: 'Pull request comment' }).fill('Let us try it later.');
  await send.click();
  await expect(detail.locator('.issue-comment').last()).toContainText('Let us try it later.');
  await expect(detail.getByRole('textbox', { name: 'Pull request comment' })).toBeEmpty();
  await page.screenshot({ path: 'test-results/closed-pull-request.png' });
});

test('shows checks beside the author of a commit', async ({ page }) => {
  await openSample(page);
  await page
    .locator('.commit-row', { hasText: /status badge|gate/i })
    .first()
    .click();
  const badge = page.locator('.author-card').getByRole('button', { name: '1 failed' });
  await expect(badge).toContainText('1 of 2 passed');
  const [card, mark] = [
    (await page.locator('.author-card').boundingBox())!,
    (await badge.boundingBox())!,
  ];
  expect(Math.abs(card.x + card.width - mark.x - mark.width)).toBeLessThanOrEqual(14);
  expect(Math.abs(card.y + card.height / 2 - mark.y - mark.height / 2)).toBeLessThanOrEqual(2);
  await badge.click();
  const checks = page.getByRole('list', { name: 'Checks' });
  await expect(checks.getByRole('listitem')).toHaveText(['build1m 9s', 'lint52s']);
  await expect(checks.getByRole('button', { name: 'Details for build' })).toBeVisible();
  await page.screenshot({ path: 'test-results/commit-checks.png' });
  await badge.click();
  await expect(checks).toHaveCount(0);
});

test('the GitHub refresh button stops turning as soon as it has loaded', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  const refresh = page.getByRole('button', { name: 'Refresh GitHub' });
  for (const name of ['Pull requests', 'Issues', 'Actions']) {
    await page.locator('.tab-bar').getByRole('button', { name, exact: true }).click();
    await expect(refresh.locator('.spinning')).toHaveCount(0);
    await refresh.click();
    // The sandbox loads at once, so the arrows stop well within one 1.2s turn.
    await expect(refresh.locator('.spinning')).toHaveCount(0, { timeout: 600 });
  }
});

test('suggests co-authors when the field is clicked or typed in', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('githubusercontent')) external.push(request.url());
  });
  await openSample(page);
  await page.getByRole('button', { name: 'Add co-authors' }).click();
  const field = page.getByRole('textbox', { name: 'Co-authors' });
  const people = page.getByRole('listbox', { name: 'People' });
  await field.click();
  // From the history, then GitHub; never the user, and nobody twice.
  await expect(people.getByRole('option')).toHaveText([
    /^Tabby Reviewer/,
    /^calico-ops/,
    /Copilot/,
  ]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/co-author-suggestions.png' });
  await people.getByRole('option', { name: /Tabby/ }).click();
  await expect(field).toHaveValue('Tabby Reviewer <tabby@example.com>, ');
  await expect(field).toBeFocused();
  await expect(people).toHaveCount(0);

  await field.pressSequentially('cop');
  await expect(people.getByRole('option')).toHaveText([/Copilot/]);
  const list = (await people.boundingBox())!;
  const box = (await field.boundingBox())!;
  expect(list.y + list.height <= box.y || list.y >= box.y + box.height).toBe(true);
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue(
    'Tabby Reviewer <tabby@example.com>, Copilot <198982749+Copilot@users.noreply.github.com>, ',
  );

  // Those already added are left out; Escape closes the list and Down opens it again.
  await field.press('End');
  await page.keyboard.press('ArrowDown');
  await expect(people.getByRole('option')).toHaveText([/^calico-ops/]);
  await page.keyboard.press('Escape');
  await expect(people).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(people).toBeVisible();
  // Tab moves on without adding anyone.
  await page.keyboard.press('Tab');
  await expect(people).toHaveCount(0);
  await expect(field).not.toHaveValue(/calico/);
  expect(external).toEqual([]);
});
