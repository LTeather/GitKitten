import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';
import { openWorkspace } from './workspace';

const state = (page: Page, key: string) =>
  page.evaluate((key) => (window as any).__gitkittenTest[key], key);
const pullRequests = async (page: Page) =>
  (await state(page, 'pullWrites')).map((write: any) => write.request);

async function open(page: Page, item: 'Pull requests' | 'View issues', options = {}) {
  await openWorkspace(page, options);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.locator('.sidebar').getByRole('button', { name: item, exact: true }).click();
}
async function openPull(page: Page, pull: Record<string, unknown> = {}) {
  await open(page, 'Pull requests', { pull });
  await page.getByRole('button', { name: 'A better flight board' }).click();
  const detail = page.getByLabel('Pull request #7');
  await expect(detail).toContainText('feature/board');
  return detail;
}

test('edits, closes and reopens a pull request', async ({ page }) => {
  const detail = await openPull(page);
  await detail.getByRole('button', { name: 'Edit title and description' }).click();
  const form = page.getByRole('form', { name: 'Edit pull request' });
  await expect(form.getByRole('textbox', { name: 'Title' })).toHaveValue('A better flight board');
  await form.getByRole('textbox', { name: 'Title' }).fill('The best board');
  await form.getByRole('textbox', { name: 'Description' }).fill('Now with **gates**.');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(detail.locator('.markdown strong')).toHaveText('gates');
  await detail.getByRole('button', { name: 'Close pull request' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Closed');
  await expect(detail.getByRole('button', { name: 'Merge pull request' })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Reopen pull request' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Open');
  expect(await pullRequests(page)).toEqual([
    { action: 'edit', number: 7, title: 'The best board', body: 'Now with **gates**.' },
    { action: 'close', number: 7 },
    { action: 'reopen', number: 7 },
  ]);
});

test('marks a draft ready and requests a reviewer', async ({ page }) => {
  const detail = await openPull(page, { draft: true });
  await detail.getByRole('button', { name: 'Ready for review' }).click();
  await expect(detail.locator('.pr-state')).toHaveText('Open');
  await detail.getByRole('button', { name: 'Edit reviewers' }).click();
  const reviewers = detail.getByRole('group', { name: 'Reviewers' });
  // The author cannot review their own pull request.
  const choices = page.getByRole('listbox', { name: 'Find reviewers' });
  const find = reviewers.getByRole('combobox');
  // The list waits until the field is clicked or typed in.
  await expect(find).toBeFocused();
  await page.waitForTimeout(300);
  await expect(choices).toHaveCount(0);
  await find.click();
  await expect(choices.getByRole('option')).toHaveCount(2);
  await expect(choices.getByRole('option', { name: 'tabby-reviewer' })).toHaveCount(0);
  await find.fill('cal');
  await expect(choices.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(reviewers.getByRole('list', { name: 'Current reviewers' })).toHaveText(/calico$/);
  // The list stays open for choosing someone else.
  await expect(find).toHaveValue('');
  await expect(find).toBeFocused();
  await expect(choices.getByRole('option', { selected: true })).toHaveAccessibleName('calico');
  await page.screenshot({ path: 'test-results/reviewers.png' });
  await page.keyboard.press('Escape');
  await expect(choices).toHaveCount(0);
  await expect(find).toHaveCount(0);
  expect(await pullRequests(page)).toEqual([
    { action: 'draft', number: 7, draft: false },
    { action: 'reviewer', number: 7, login: 'calico', remove: false },
  ]);
});

test('lists closed and merged pull requests', async ({ page }) => {
  await open(page, 'Pull requests');
  await chooseChoice(page.getByRole('button', { name: 'Show pull requests' }), 'pulls_closed');
  const card = page.locator('.github-card', { hasText: 'An older board' });
  await expect(card).toContainText('Merged');
  await expect(page.getByRole('button', { name: 'A better flight board' })).toHaveCount(0);
});

test('shows Markdown as formatting and never as HTML', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  const detail = await openPull(page, {
    body: [
      '<!-- template notes -->',
      '## Why',
      'Fixes #12 for @tabby-cat. See [the docs](https://example.com/docs) and `code #3`.',
      '',
      '- [x] Done',
      '- [ ] Waiting',
      '',
      '| Gate | Open |',
      '| --- | --- |',
      '| B7 | no |',
      '',
      '```ts',
      'const gate = 7;',
      '```',
      '',
      '![Board](https://tracker.test/a.png)',
      '',
      '<img src="https://tracker.test/b.png" onerror="window.hacked = true">',
      '',
      '<script>window.hacked = true</script>',
      '',
      '[bad](javascript:window.hacked=true)',
    ].join('\n'),
  });
  const body = detail.locator('.pr-body .markdown');
  await expect(body.getByRole('heading', { name: 'Why' })).toBeVisible();
  await expect(body).not.toContainText('template notes');
  await expect(body.getByRole('checkbox')).toHaveCount(2);
  await expect(body.getByRole('checkbox', { name: 'Done', exact: true })).toBeChecked();
  await expect(body.getByRole('cell', { name: 'B7' })).toBeVisible();
  await expect(body.locator('pre .hljs-keyword')).toHaveText('const');
  await expect(body.locator('img, script')).toHaveCount(0);
  await expect(body.getByRole('link', { name: 'bad' })).toHaveCount(0);
  await expect(body.getByRole('link', { name: 'Board' })).toBeVisible();
  await detail.screenshot({ path: 'test-results/markdown.png' });

  // GitHub links open directly; others show where they go first.
  await body.getByRole('link', { name: '#12' }).click();
  expect((await state(page, 'openedUrls')).at(-1)).toBe('https://github.com/kitten/cat/issues/12');
  await body.getByRole('link', { name: 'the docs' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open this link?' });
  await expect(dialog).toContainText('https://example.com/docs');
  expect(await state(page, 'externalUrls')).toEqual([]);
  await dialog.getByRole('button', { name: 'Open link' }).click();
  await expect.poll(() => state(page, 'externalUrls')).toEqual(['https://example.com/docs']);
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
  expect(requests.filter((url) => url.includes('tracker.test'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('labels and assigns an issue', async ({ page }) => {
  await open(page, 'View issues');
  await page.getByRole('button', { name: 'Gate B7 is stuck' }).click();
  const detail = page.getByLabel('Issue #12');
  await detail.getByRole('button', { name: 'Edit labels' }).click();
  const labels = detail.getByRole('group', { name: 'Labels' });
  await labels.getByRole('checkbox', { name: 'gates' }).click();
  await expect(labels.getByRole('listitem')).toHaveText(['bug', 'gates']);
  await labels.getByRole('checkbox', { name: 'bug' }).click();
  await expect(labels.getByRole('listitem')).toHaveText(['gates']);
  await page.screenshot({ path: 'test-results/issue-labels.png' });
  await detail.getByRole('button', { name: 'Edit assignees' }).click();
  const people = detail.getByRole('group', { name: 'Assignees' });
  const choices = page.getByRole('listbox', { name: 'Find assignees' });
  await people.getByRole('combobox').click();
  await choices.getByRole('option', { name: 'calico' }).click();
  await expect(people.getByRole('listitem')).toHaveText([/calico$/]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/assignees.png' });
  await choices.getByRole('option', { name: 'calico', selected: true }).click();
  await expect(people.getByRole('listitem')).toHaveCount(0);
  expect(await state(page, 'issueWrites')).toEqual([
    { action: 'label', number: 12, label: 'gates', remove: false },
    { action: 'label', number: 12, label: 'bug', remove: true },
    { action: 'assign', number: 12, login: 'calico', remove: false },
    { action: 'assign', number: 12, login: 'calico', remove: true },
  ]);
});

test('searches issues by text, label and assignee', async ({ page }) => {
  await open(page, 'View issues');
  await expect(page.getByRole('button', { name: 'Gate B7 is stuck' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search issues' }).fill('stuck gate');
  await expect(page.getByRole('button', { name: 'A found issue' })).toBeVisible();
  await chooseChoice(page.getByRole('button', { name: 'Label: ' }), 'good first issue');
  await chooseChoice(page.getByRole('button', { name: 'Assignee: ' }), '@me');
  await expect
    .poll(async () => (await state(page, 'issueSearches')).at(-1))
    .toEqual({
      text: 'stuck gate',
      label: 'good first issue',
      assignee: '@me',
      closed: false,
      page: 1,
    });
});

const review = { repo: 'kitten/cat', number: 9, title: 'Paint the gates' };
async function nextCheck(page: Page, alerts: Record<string, unknown[]>) {
  await page.evaluate((alerts) => ((window as any).__gitkittenTest.alerts = alerts), alerts);
  await page.clock.runFor(5 * 60_000);
}

test('notifies about new review requests and failed checks', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => (document.hasFocus = () => false));
  await openWorkspace(page);
  // The first look only remembers what is already waiting.
  await nextCheck(page, { reviews: [{ ...review, number: 1 }], failing: [] });
  expect(await state(page, 'notices')).toEqual([]);
  await nextCheck(page, { reviews: [{ ...review, number: 1 }, review], failing: [] });
  await expect
    .poll(() => state(page, 'notices'))
    .toEqual([{ title: 'Review requested', body: 'Paint the gates (kitten/cat#9)' }]);
  // In front, the app itself says so.
  await page.evaluate(() => (document.hasFocus = () => true));
  await nextCheck(page, { reviews: [review], failing: [{ ...review, number: 3 }] });
  await expect(page.getByText('Checks failed: Paint the gates (kitten/cat#3)')).toBeVisible();
  expect(await state(page, 'notices')).toHaveLength(1);
});

test('notifies when an action succeeds or fails, soon after it finishes', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => (document.hasFocus = () => false));
  const run = (id: number, conclusion: string | null) => ({
    id,
    attempt: 1,
    name: 'Release',
    title: 'Open the gates',
    branch: 'main',
    event: 'push',
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    pulls: [],
  });
  const setRuns = (runs: unknown[]) =>
    page.evaluate((runs) => ((window as any).__gitkittenTest.startedRuns = runs), runs);
  const asked = async () =>
    (await state(page, 'commands')).filter((name: string) => name === 'github_started_runs').length;
  await openWorkspace(page, { startedRuns: [run(1, 'failure'), run(2, null), run(3, null)] });
  await page.clock.runFor(16_000);
  await expect.poll(asked).toBe(1);
  expect(await state(page, 'notices')).toEqual([]);
  // Runs under way are asked about every 15 seconds.
  await setRuns([run(1, 'failure'), run(2, 'success'), run(3, 'failure')]);
  await page.clock.runFor(16_000);
  await expect
    .poll(() => state(page, 'notices'))
    .toEqual([
      { title: 'Release succeeded', body: 'Open the gates (kitten/cat, main)' },
      { title: 'Release failed', body: 'Open the gates (kitten/cat, main)' },
    ]);
  const before = await asked();
  // With nothing running, the open project is asked about once a minute.
  await page.clock.runFor(61_000);
  await expect.poll(asked).toBe(before + 1);
});

test('mutes a workflow and one kind of result', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => (document.hasFocus = () => false));
  const run = (id: number, name: string, conclusion: string | null) => ({
    id,
    attempt: 1,
    name,
    title: 'Open the gates',
    branch: 'main',
    event: 'push',
    status: conclusion ? 'completed' : 'in_progress',
    conclusion,
    pulls: [],
  });
  await openWorkspace(page, { startedRuns: [run(1, 'CI', null)] });
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  await page.locator('.github-panel').getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Open gate B7' }).click();
  const detail = page.getByLabel('Workflow run 41');
  await detail.getByRole('button', { name: 'Mute workflow', exact: true }).click();
  await expect(detail.getByRole('button', { name: 'Unmute workflow' })).toBeVisible();
  await page.clock.runFor(1_000);
  await page.screenshot({ path: 'test-results/mute-workflow.png' });

  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.getByRole('heading', { name: 'Notifications' }).click();
  const successes = page.getByRole('switch', { name: 'Successful actions' });
  await successes.click();
  await expect(successes).not.toBeChecked();
  await page.clock.runFor(16_000);
  const unmute = page.getByRole('button', { name: 'Unmute CI in kitten/cat' });
  await unmute.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/muted-workflows.png' });

  const finish = (runs: unknown[]) =>
    page.evaluate((runs) => ((window as any).__gitkittenTest.startedRuns = runs), runs);
  const titles = async () =>
    (await state(page, 'notices')).map((notice: { title: string }) => notice.title);
  const first = [run(1, 'CI', 'failure'), run(2, 'Release', 'failure'), run(3, 'Docs', 'success')];
  await finish(first);
  await page.clock.runFor(61_000);
  await expect.poll(titles).toEqual(['Release failed']);

  // Unmuted, only later runs are announced.
  await unmute.click();
  await expect(unmute).toBeHidden();
  await finish([...first, run(4, 'CI', 'failure')]);
  await page.clock.runFor(61_000);
  await expect.poll(titles).toEqual(['Release failed', 'CI failed']);

  const actions = page.getByRole('switch', { name: 'Finished actions' });
  await actions.click();
  await expect(page.getByRole('switch', { name: 'Failed actions' })).toBeDisabled();
});

test('notification settings sit below appearance and turn each kind off', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => (document.hasFocus = () => false));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Account menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const headings = page.locator('.settings-collapsible h3');
  await expect(headings.nth(0)).toHaveText('Appearance');
  await expect(headings.nth(1)).toHaveText('Notifications');
  await headings.nth(1).click();
  const reviews = page.getByRole('switch', { name: 'Review requests' });
  const checks = page.getByRole('switch', { name: 'Failed checks' });
  await reviews.click();
  await expect(reviews).not.toBeChecked();
  await expect(checks).toBeChecked();

  await nextCheck(page, { reviews: [], failing: [] });
  await nextCheck(page, { reviews: [review], failing: [{ ...review, number: 3 }] });
  await expect
    .poll(async () => (await state(page, 'notices')).map((notice: any) => notice.title))
    .toEqual(['Checks failed']);

  // Off altogether: nothing is asked of GitHub, and the kinds are disabled.
  await page.getByRole('switch', { name: 'Show notifications' }).click();
  await expect(checks).toBeDisabled();
  await expect(page.getByRole('switch', { name: 'Finished actions' })).toBeDisabled();
  await page.evaluate(() => ((window as any).__gitkittenTest.commands = []));
  await page.clock.runFor(11 * 60_000);
  const commands = await state(page, 'commands');
  expect(commands).not.toContain('github_alerts');
  expect(commands).not.toContain('github_started_runs');
});
