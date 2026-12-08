import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';
import { demoCommits } from '../../src/demo';
import type { Commit } from '../../src/types';

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** The sandbox, whose history depends on the branch on show. */
async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(heading(page, 'Commit history')).toBeVisible();
}
async function switchTo(page: Page, branch: string) {
  await page.getByLabel('Current branch', { exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Branches', exact: true })
    .getByRole('option', { name: branch, exact: true })
    .click();
  // The sample has changes, which stay behind in a stash.
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
const history = (length: number): Commit[] =>
  Array.from({ length }, (_, index) => ({
    ...demoCommits[0],
    oid: (index + 1).toString(16).padStart(40, '0'),
    parents: index < length - 1 ? [(index + 2).toString(16).padStart(40, '0')] : [],
    subject: `Commit number ${index + 1}`,
  }));

test('switching branch shows its history and only the branches in it', async ({ page }) => {
  await openSample(page);
  await switchTo(page, 'feature/flight-board');
  await expect(heading(page, 'feature/flight-board')).toBeVisible();
  const legend = page.getByLabel('History branch names');
  await expect(legend.getByRole('button', { name: 'Jump to feature/flight-board' })).toBeVisible();
  // Its commits are not part of this branch.
  await expect(page.locator('.commit-row', { hasText: 'Light up the gates' })).toHaveCount(0);
  await expect(legend.getByRole('button', { name: /gate-lights/ })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/branch-view.png' });
});

test('the history follows a switch whose changes conflict with the new branch', async ({
  page,
}) => {
  await openSample(page);
  await page.getByLabel('Current branch', { exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Branches', exact: true })
    .getByRole('option', { name: 'fix/passenger-routing', exact: true })
    .click();
  // Bring the changes along: the switch works, but putting them back does not.
  await page.getByRole('dialog').getByRole('radio').nth(1).check();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  await expect(page.getByLabel('Current branch', { exact: true })).toContainText(
    'fix/passenger-routing',
  );
  await expect(page.locator('.history-title h2')).toHaveText('fix/passenger-routing');
  await page.screenshot({ path: 'test-results/switch-conflict.png' });
});

test('the history changes when a merge starts, not when its branch is chosen', async ({ page }) => {
  await openSample(page);
  const merge = async () => {
    await page.getByLabel('Current branch', { exact: true }).click();
    await page.getByRole('button', { name: /^Choose a branch to merge into/ }).click();
    await page
      .getByRole('dialog')
      .getByRole('option', { name: 'feature/flight-board', exact: true })
      .click();
  };
  await merge();
  const title = page.locator('.history-title h2');
  const start = page.getByRole('button', { name: 'Merge feature/flight-board into main' });
  await expect(start).toBeEnabled();
  await expect(title).toHaveText('Commit history');
  await page.screenshot({ path: 'test-results/merge-choice.png' });
  await page.keyboard.press('Escape');
  await expect(title).toHaveText('Commit history');
  await merge();
  await start.click();
  await expect(title).toHaveText('main');
});

test('older commits load by scrolling, and another view starts at the top', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(
    (commits) =>
      Object.assign((window as any).__gitkittenTest, {
        historyCommits: commits,
        historyPages: true,
      }),
    history(600),
  );
  await page.getByRole('button', { name: 'Refresh repository' }).click();
  await expect(page.getByText('250 commits loaded')).toBeVisible();
  const scroll = page.getByLabel('Commit history', { exact: true });
  const toEnd = () => scroll.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
  await toEnd();
  await expect(page.getByText('500 commits loaded')).toBeVisible();
  await toEnd();
  await expect(page.getByText('600 commits loaded')).toBeVisible();
  await toEnd();
  await expect(page.getByText('Commit number 600', { exact: true })).toBeVisible();
  await expect(page.locator('.load-more')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
  await page.locator('.branch-name', { hasText: 'feature/flight-board' }).first().click();
  await expect(page.getByText('250 commits loaded')).toBeVisible();
  expect(await scroll.evaluate((node) => node.scrollTop)).toBe(0);
});

test('a cut-off commit message shows in full on hover', async ({ page }) => {
  const [first, second] = history(2);
  const subject = `Explain ${'every departure '.repeat(20)}at last`;
  await openWorkspace(page, { historyCommits: [{ ...first, subject }, second] });
  const tooltip = page.getByRole('tooltip');
  await page.getByText('Commit number 2', { exact: true }).hover();
  await page.waitForTimeout(700);
  await expect(tooltip).toHaveCount(0);
  await page.locator('.commit-subject').first().hover();
  await expect(tooltip).toHaveText(subject);
});

test('lane backgrounds fade in above a line that starts below the top', async ({ page }) => {
  const [tip, side, root] = history(3);
  await openWorkspace(page, {
    historyCommits: [
      { ...tip, parents: [root.oid] },
      { ...side, parents: [root.oid] },
      { ...root, parents: [] },
    ],
  });
  const bands = (row: number) => page.locator('.commit-row').nth(row).locator('.graph-lane-band');
  // The first line starts at the top; the second one a row below it.
  await expect(bands(0)).toHaveCount(1);
  await expect(bands(0)).not.toHaveAttribute('fill', /^url/);
  await expect(bands(1)).toHaveCount(2);
  await expect(bands(1).nth(1)).toHaveAttribute('fill', /^url/);
  const stops = page.locator('.commit-row').nth(1).locator('stop');
  await expect(stops.first()).toHaveAttribute('stop-opacity', '0');
  await expect(stops.last()).toHaveAttribute('stop-opacity', '1');
  await page.locator('.history-panel').screenshot({ path: 'test-results/lane-fade.png' });
});

test('the toolbar shows the pull request of the branch and re-runs its checks', async ({
  page,
}) => {
  await openSample(page);
  const badge = page.getByLabel(/^Pull request #\d+: /);
  await expect(badge).toHaveCount(0);
  await switchTo(page, 'feature/flight-board');
  await expect(badge).toHaveAccessibleName(/Some checks were not successful/);
  await badge.click();
  const menu = page.locator('.pull-popover');
  await expect(menu.getByRole('status')).toContainText('1 failed, 1 successful');
  await page.screenshot({ path: 'test-results/pull-badge-failed.png' });
  await menu.getByRole('button', { name: 'Re-run failed' }).click();
  await expect(menu.getByRole('status')).toContainText("Some checks haven't completed yet");
  await expect(menu.getByRole('button', { name: 'Re-run checks' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/pull-badge-pending.png' });
  // The sandbox finishes a second attempt after a few seconds, and the icon pops.
  await menu.locator('.pull-state.settled-success').waitFor({ timeout: 25_000 });
  await expect(menu.getByRole('status')).toContainText('All checks have passed');
  await page.screenshot({ path: 'test-results/pull-badge-passed.png' });
  await menu.getByRole('button', { name: 'Live departure board' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByLabel(/^Pull request #\d+$/).first()).toBeVisible();
});

test('long workflow names never make the sidebar scroll sideways', async ({ page }) => {
  const name = `deploy_${'everything_'.repeat(14)}now`;
  await openWorkspace(page);
  await page.evaluate((name) => {
    const state = (window as any).__gitkittenTest;
    Object.assign(state.run, { display_title: name, name, head_branch: name });
    for (const job of state.jobs) job.name = name;
    state.workflowFiles = {
      [`.github/workflows/${name}.yml`]: `on:\n  workflow_dispatch:\n    inputs:\n      gate: { description: ${name} }\n`,
    };
  }, name);
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
  await page.getByRole('button', { name: 'View actions' }).click();
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('list', { name: 'Jobs' })).toBeVisible();
  await page.getByRole('button', { name: 'Run workflow' }).click();
  const form = page.getByRole('form', { name: 'Run workflow' });
  await expect(form.getByRole('textbox')).toBeVisible();
  for (const part of [page.locator('#changes-panel'), form])
    expect(await part.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/long-workflow-names.png' });
});

test('a branch switch covers the history until the new one is on screen', async ({ page }) => {
  await openWorkspace(page);
  await page.evaluate(() => {
    const state = (window as any).__gitkittenTest;
    state.mutateHold = new Promise((resolve) => (state.releaseMutation = resolve));
  });
  await page.getByLabel('Current branch', { exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Branches', exact: true })
    .getByRole('option', { name: 'feature/flight-board', exact: true })
    .click();
  await page.getByRole('button', { name: 'Switch branch', exact: true }).click();
  // The menu and the question make way at once, and no toast repeats what the cover says.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.branch-picker')).not.toHaveAttribute('open');
  const cover = page.locator('.center-panel .opening-cover');
  await expect(cover).toHaveText('Switching to feature/flight-board…');
  await expect(cover).toHaveCSS('opacity', '1');
  await expect(page.locator('.toast.working')).toHaveCount(0);
  await expect(page.locator('.center-panel .opening-content')).toHaveAttribute('inert', '');
  await page.screenshot({ path: 'test-results/switching-branch.png' });
  await page.evaluate(() => (window as any).__gitkittenTest.releaseMutation());
  await expect(cover).toHaveCount(0);
  await expect(page.locator('.center-panel .opening-content')).not.toHaveAttribute('inert');
});
