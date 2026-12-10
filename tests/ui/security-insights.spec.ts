import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';

async function openSample(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
  return errors;
}
const searchCount = (page: Page) => page.locator('.search-count');

test('lists security alerts by severity and filters them by kind', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'View security alerts' }).click();
  const summary = page.getByRole('list', { name: 'Open alerts by severity' });
  await expect(summary).toContainText('1 Critical');
  await expect(summary).toContainText('1 High');
  await expect(summary).toContainText('1 Medium');
  await expect(summary).toContainText('1 Low');
  const titles = page.locator('.github-panel .item-card .pr-title');
  await expect(titles).toHaveText([
    'Crafted schedules can run code while parsing',
    'Flight names are written to the page as HTML',
    'Unbounded memory use when reading large gate maps',
    'Unused variable',
  ]);
  await page.getByRole('button', { name: 'Crafted schedules can run code while parsing' }).click();
  await expect(page.locator('.alert-detail')).toContainText('Update to 2.4.1 or later');
  await expect(page.locator('.alert-detail')).toContainText('package-lock.json');

  await chooseChoice(page.getByRole('button', { name: 'Show alerts from' }), 'code_scanning');
  await expect(titles).toHaveText([
    'Flight names are written to the page as HTML',
    'Unused variable',
  ]);
  await page.getByRole('button', { name: 'Flight names are written to the page as HTML' }).click();
  await expect(page.locator('.alert-detail')).toContainText('src/components/FlightBoard.tsx:14');
  expect(errors).toEqual([]);
});

test('puts urgent security alerts in the inbox and opens them in the Security tab', async ({
  page,
}) => {
  await openSample(page);
  await page.getByRole('button', { name: /^Inbox/ }).click();
  const section = page.getByRole('region', { name: 'Security alerts in your repositories' });
  await expect(section.locator('.inbox-item')).toHaveCount(2);
  await expect(section.locator('.inbox-item').first()).toContainText(
    'flight-schedule-parser: Crafted schedules can run code while parsing',
  );
  await expect(section).toContainText('kitten/idle-airways · critical · Dependabot');
  await section.locator('.inbox-item').first().click();
  await expect(page.getByRole('list', { name: 'Open alerts by severity' })).toBeVisible();
  await expect(page.locator('.github-panel .tab-bar .active')).toHaveText('Security');
});

test('summarises commit activity and contributors from the loaded history', async ({ page }) => {
  const errors = await openSample(page);
  await page.getByRole('tab', { name: 'Repository', exact: true }).click();
  await page.getByRole('button', { name: 'Repository insights…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Repository insights' });
  await expect(dialog).toContainText(/From the \d+ commits loaded in History/);
  await expect(dialog.getByRole('img', { name: /^Commits per week from/ })).toBeVisible();
  const people = dialog.getByRole('table');
  await expect(people.getByRole('rowheader', { name: 'Demo Kitten' })).toBeVisible();
  await expect(people.getByRole('rowheader', { name: 'Tabby Reviewer' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('steps through history matches with Enter and clears with Escape', async ({ page }) => {
  await openSample(page);
  const search = page.getByRole('textbox', { name: 'Find a commit' });
  await search.fill('board');
  await expect(searchCount(page)).toHaveText(/^\d+ matches in \d+ loaded commits$/);
  const total = Number((await searchCount(page).textContent())!.split(' ')[0]);
  expect(total).toBeGreaterThan(1);
  await search.press('Enter');
  await expect(searchCount(page)).toHaveText(new RegExp(`^Match 1 of ${total} in`));
  await search.press('Enter');
  await expect(searchCount(page)).toHaveText(new RegExp(`^Match 2 of ${total} in`));
  await search.press('Shift+Enter');
  await search.press('Shift+Enter');
  // Going back past the first match goes round to the last.
  await expect(searchCount(page)).toHaveText(new RegExp(`^Match ${total} of ${total} in`));
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(searchCount(page)).toHaveText(new RegExp(`^Match 1 of ${total} in`));
  await expect(page.locator('.commit-row.selected mark').first()).toHaveText(/board/i);

  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(searchCount(page)).toHaveCount(0);
  await search.fill('x');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
});

test('removes an item from the inbox, and keeps it removed after refreshing', async ({ page }) => {
  await openSample(page);
  const bell = page.getByRole('button', { name: /^Inbox/ });
  await bell.click();
  const section = page.getByRole('region', { name: 'Security alerts in your repositories' });
  await expect(section.locator('.inbox-item')).toHaveCount(2);
  await section
    .getByRole('button', { name: /^Remove flight-schedule-parser: Crafted schedules/ })
    .click();
  await expect(section.locator('.inbox-item')).toHaveCount(1);
  await expect(section).not.toContainText('flight-schedule-parser');
  // The keyboard stays in the list, on the next item.
  await expect(section.locator('.inbox-item')).toBeFocused();

  await page.keyboard.press('Escape');
  await bell.click();
  await expect(section.locator('.inbox-item')).toHaveCount(1);
  // Refreshing asks GitHub again; what was removed stays removed.
  await page.getByRole('button', { name: 'Refresh inbox' }).click();
  await expect(section.locator('.inbox-item')).toHaveCount(1);
});
