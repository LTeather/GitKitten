import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';
import { openWorkspace } from './workspace';

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);

async function openTab(page: Page, tab: 'Issues' | 'Actions', options = {}) {
  await openWorkspace(page, options);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.locator('.github-panel').getByRole('button', { name: tab, exact: true }).click();
}
async function openIssue(page: Page) {
  await openTab(page, 'Issues');
  await page.getByRole('button', { name: 'Gate B7 is stuck' }).click();
  const detail = page.getByLabel('Issue #12');
  await expect(detail).toContainText('Only at gate B7.');
  return detail;
}

test('lists issues without pull requests and creates one', async ({ page }) => {
  await openTab(page, 'Issues');
  const panel = page.locator('.github-panel');
  await expect(panel.getByRole('button', { name: 'Gate B7 is stuck' })).toBeVisible();
  await expect(panel).not.toContainText('A better flight board');
  // All four tabs and the refresh button stay on one line.
  const tabs = await panel.locator('.tab-bar button').all();
  const tops = await Promise.all(tabs.map(async (tab) => (await tab.boundingBox())!));
  const centres = tops.map((box) => Math.round(box.y + box.height / 2));
  expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(4);

  await panel.getByRole('button', { name: 'New issue' }).click();
  const form = page.getByRole('form', { name: 'New issue' });
  await expect(form.getByRole('button', { name: 'Create issue' })).toBeDisabled();
  await form.getByRole('textbox', { name: 'Title' }).fill('  Lost luggage ');
  await form.getByRole('textbox', { name: 'Description' }).fill('Two bags.');
  await form.getByRole('button', { name: 'Create issue' }).click();
  await expect(page.getByLabel('Issue #13')).toContainText('Two bags.');
  expect(await state(page, 'issueWrites')).toEqual([
    { action: 'create', title: 'Lost luggage', body: 'Two bags.' },
  ]);
});

test('comments on, closes and reopens an issue', async ({ page }) => {
  const detail = await openIssue(page);
  await detail.getByRole('textbox', { name: 'Issue comment' }).fill('On it.');
  await detail.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(detail.locator('.issue-comment')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/issue-detail.png' });
  await detail.getByRole('button', { name: 'Not planned' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Not planned');
  // A closed issue offers no branch or closing commit.
  await expect(detail.getByRole('button', { name: /Create branch|Close/ })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Reopen issue' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Open');
  expect(await state(page, 'issueWrites')).toEqual([
    { action: 'comment', number: 12, body: 'On it.' },
    { action: 'close', number: 12, reason: 'not_planned' },
    { action: 'reopen', number: 12 },
  ]);
  await chooseChoice(page.getByRole('button', { name: 'Show issues' }), 'issues_closed');
  await expect(page.getByText('No closed issues.')).toBeVisible();
});

test('starts a branch named after an issue', async ({ page }) => {
  const detail = await openIssue(page);
  await detail.getByRole('button', { name: 'Create branch' }).click();
  const dialog = page.getByRole('dialog', { name: 'Branch for #12' });
  await expect(dialog.getByRole('textbox')).toHaveValue('12-gate-b7-is-stuck');
});

test('closes an issue with the next commit', async ({ page }) => {
  const detail = await openIssue(page);
  await detail.getByRole('button', { name: 'Close with commit' }).click();
  await expect(page.getByRole('textbox', { name: 'Commit summary' })).toHaveValue('');
  await expect(page.getByRole('textbox', { name: /description/i })).toHaveValue('Closes #12');
  // Nothing is sent to GitHub until the commit is pushed.
  expect(await state(page, 'issueWrites')).toEqual([]);
});

test('shows a failed job, its log and re-runs it', async ({ page }) => {
  await openTab(page, 'Actions');
  await page.getByRole('button', { name: 'Open gate B7' }).click();
  const run = page.getByLabel('Workflow run 41');
  await expect(run).toContainText('Failed at: Run npm test');
  await page.screenshot({ path: 'test-results/workflow-run.png' });
  await run.getByRole('button', { name: 'Log of test' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log: test' });
  await expect(dialog).toContainText('1 error · showing the end of a long log');
  await expect(dialog.locator('.log-error')).toHaveText(
    'Error: Process completed with exit code 1.',
  );
  await expect(dialog.getByRole('region', { name: 'Job log' })).not.toContainText('##[');
  await page.screenshot({ path: 'test-results/job-log.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Only the failed job can be re-run by itself.
  await expect(run.getByRole('button', { name: 'Re-run lint' })).toHaveCount(0);
  await run.getByRole('button', { name: 'Re-run test' }).click();
  await expect(run.getByRole('button', { name: 'Cancel run' })).toBeVisible();
  await expect(run.getByRole('button', { name: /^Re-run/ })).toHaveCount(0);
  expect(await state(page, 'runWrites')).toEqual([{ action: 'rerun_job', job: 1 }]);
});

test('reports a refused re-run and keeps the result', async ({ page }) => {
  await openTab(page, 'Actions', { runError: 'Must have admin rights (HTTP 403).' });
  await page.getByRole('button', { name: 'Open gate B7' }).click();
  const run = page.getByLabel('Workflow run 41');
  await run.getByRole('button', { name: 'Re-run failed jobs' }).click();
  await expect(page.getByText('Must have admin rights (HTTP 403).').first()).toBeVisible();
  await expect(run.getByRole('button', { name: 'Re-run failed jobs' })).toBeEnabled();
});

test('follows a running workflow until it finishes', async ({ page }) => {
  await page.clock.install();
  await openTab(page, 'Actions');
  await page.evaluate(() => {
    const test = (window as any).__gitkittenTest;
    test.run = { ...test.run, status: 'in_progress', conclusion: null };
  });
  await page.getByRole('button', { name: 'Refresh GitHub' }).click();
  const card = page.locator('.github-card', { hasText: 'Open gate B7' });
  await expect(card).toContainText('In progress');
  await page.evaluate(() => {
    const test = (window as any).__gitkittenTest;
    test.run = { ...test.run, status: 'completed', conclusion: 'success' };
  });
  await page.clock.runFor(11_000);
  await expect(card).toContainText('Passed');
  // Finished runs are not polled.
  const requests = () =>
    page.evaluate(
      () =>
        (window as any).__gitkittenTest.commands.filter(
          (command: string) => command === 'github_get',
        ).length,
    );
  const before = await requests();
  await page.clock.runFor(25_000);
  expect(await requests()).toBe(before);
});

test('run buttons keep their places and colours in every state', async ({ page }) => {
  await openTab(page, 'Actions');
  await page.getByRole('button', { name: 'Open gate B7' }).click();
  const actions = page.locator('.run-actions');
  const place = async (name: string) => {
    const button = actions.getByRole('button', { name, exact: true });
    await expect(button).toHaveClass('tint-accent');
    const outer = (await actions.boundingBox())!;
    const box = (await button.boundingBox())!;
    return [box.x - outer.x, box.y - outer.y, box.width].map(Math.round);
  };
  const places = async () => [await place('Mute workflow'), await place('Open on GitHub')];
  await expect(actions.getByRole('button', { name: /^Re-run/ })).toHaveCount(2);
  await actions.screenshot({ path: 'test-results/run-actions-failed.png', animations: 'disabled' });
  const failed = await places();
  for (const [status, conclusion, name, tint] of [
    ['completed', 'success', 'Re-run all jobs', 'tint-amber'],
    ['in_progress', null, 'Cancel run', 'tint-red'],
  ]) {
    await page.evaluate((change) => Object.assign((window as any).__gitkittenTest.run, change), {
      status,
      conclusion,
    });
    await page.getByRole('button', { name: 'Refresh GitHub' }).click();
    await expect(actions.getByRole('button')).toHaveCount(3);
    await expect(actions.getByRole('button', { name: name! })).toHaveClass(tint!);
    await actions.screenshot({ path: `test-results/run-actions-${status}.png` });
    expect(await places()).toEqual(failed);
  }
});

test('the sandbox simulates issues and workflow runs', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  const panel = page.locator('.github-panel');
  await panel.getByRole('button', { name: 'Issues', exact: true }).click();
  await page.getByRole('button', { name: 'Departure board flickers at midnight' }).click();
  await page.getByLabel('Issue #12').getByRole('button', { name: 'Close issue' }).click();
  await expect(page.getByLabel('Issue #12').locator('.pr-state')).toHaveText('Closed');
  await panel.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Live departure board' }).click();
  const run = page.getByLabel('Workflow run 41');
  await run.getByRole('button', { name: 'Log of build' }).click();
  await expect(page.locator('.log-error').first()).toContainText('is not assignable');
  await page.screenshot({ path: 'test-results/sandbox-log.png' });
  await page.keyboard.press('Escape');
  await run.getByRole('button', { name: 'Re-run failed jobs' }).click();
  await expect(run.getByRole('button', { name: 'Cancel run' })).toBeVisible();
});

test('the Repository sidebar opens issues and actions directly', async ({ page }) => {
  await openWorkspace(page);
  const branches = page.getByRole('tab', { name: 'Repository', exact: true });
  const active = page.locator('.github-panel .tab-bar .active');
  await branches.click();
  const items = page.locator('.sidebar > .nav-item');
  await expect(items.nth(0)).toContainText('Pull requests');
  await expect(items.nth(1)).toContainText('View issues');
  await expect(items.nth(2)).toContainText('View actions');
  await page.locator('.sidebar').screenshot({ path: 'test-results/sidebar-github.png' });
  await page.getByRole('button', { name: 'View issues', exact: true }).click();
  await expect(active).toHaveText('Issues');
  await expect(page.getByRole('button', { name: 'Gate B7 is stuck' })).toBeVisible();
  // The panel is still open behind the Repository tab, and switches.
  await branches.click();
  await page.getByRole('button', { name: 'View actions', exact: true }).click();
  await expect(active).toHaveText('Actions');
  await page.getByRole('button', { name: 'Close GitHub panel' }).click();
  await branches.click();
  await page.locator('.sidebar').getByRole('button', { name: 'Pull requests' }).click();
  await expect(active).toHaveText('Pull requests');
});

test('a commit message being written survives other panels', async ({ page }) => {
  await openWorkspace(page);
  const summary = page.getByRole('textbox', { name: 'Commit summary' });
  const description = page.getByRole('textbox', { name: /description/i });
  await summary.fill('Free gate B7');
  await description.fill('The latch was stuck.');
  await page.getByRole('button', { name: /Add live departure status/ }).click();
  await expect(summary).toBeHidden();
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'View issues', exact: true }).click();
  await page.getByRole('button', { name: 'Gate B7 is stuck' }).click();
  await page.getByRole('button', { name: 'Close with commit' }).click();
  await expect(summary).toHaveValue('Free gate B7');
  await expect(description).toHaveValue('The latch was stuck.\n\nCloses #12');
});
