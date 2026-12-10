import { expect, test, type Page } from '@playwright/test';
import { chooseChoice } from './choice';

// These run the real app in the browser sandbox.
async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}
const board = 'src/components/FlightBoard.tsx';
/** Long enough on screen to count as looked at. */
const look = (page: Page) => page.waitForTimeout(500);

test('goes back and forward through commits and files', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openSample(page);
  const diff = page.getByRole('region', { name: 'File diff' });
  const chosen = page.locator('.commit-row.selected');
  const inspector = page.locator('#changes-panel');
  await look(page);
  await page.getByRole('button', { name: board, exact: true }).click();
  await expect(diff).toBeVisible();
  await look(page);
  await page.getByRole('button', { name: 'Close diff', exact: true }).click();
  await look(page);

  // A commit, then one of its files.
  await page.locator('.commit-row').nth(1).click();
  await expect(chosen).toHaveCount(1);
  const subject = await chosen.innerText();
  await look(page);
  const changed = inspector.locator('[data-file]').first();
  const name = (await changed.getAttribute('data-file'))!;
  await changed.click();
  await expect(diff).toContainText(name);
  await look(page);

  await page.keyboard.press('Alt+ArrowLeft');
  await expect(diff).toHaveCount(0);
  expect(await chosen.innerText()).toBe(subject);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(diff).toContainText(board);

  // Forward again, straight to the commit's file.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+ArrowRight');
  await expect(diff).toContainText(name);
  await page.getByRole('button', { name: 'Close diff', exact: true }).click();
  expect(await chosen.innerText()).toBe(subject);

  // The keys belong to the text while typing.
  await page.getByRole('textbox', { name: 'Find a commit' }).focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await look(page);
  await expect(diff).toHaveCount(0);

  // The mouse's back button and the command palette do the same.
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3 })));
  await expect(diff).toContainText(name);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('forward');
  await page.keyboard.press('Enter');
  await expect(diff).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('returns to the history a commit was seen in', async ({ page }) => {
  await openSample(page);
  await page.locator('.commit-row').nth(2).click();
  const chosen = page.locator('.commit-row.selected');
  // By ID: the row's text changes as its avatar replaces the author's initials.
  const oid = await chosen.getAttribute('data-oid');
  await look(page);
  const file = page.locator('#changes-panel [data-file]').first();
  await file.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'File history' }).click();
  const heading = page.getByRole('heading', { name: /^History of / });
  await expect(heading).toBeVisible();
  await look(page);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(heading).toHaveCount(0);
  await expect(chosen).toHaveAttribute('data-oid', oid!);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(heading).toBeVisible();
});

test('searches and filters pull requests', async ({ page }) => {
  await openSample(page);
  await page.keyboard.press('Control+4');
  const gates = page.getByRole('button', { name: 'Light up the gates' });
  const night = page.getByRole('button', { name: 'Try a night-time terminal' });
  await expect(gates).toBeVisible();
  await expect(night).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search pull requests' });
  await search.fill('night-time');
  await expect(gates).toHaveCount(0);
  await expect(night).toBeVisible();
  await search.fill('nothing like this');
  await expect(page.getByText('No pull requests match.')).toBeVisible();
  // The field stays in place while results load.
  await expect(search).toBeFocused();
  await search.fill('');
  await expect(night).toBeVisible();
  await chooseChoice(page.getByRole('button', { name: 'Whose pull requests' }), 'review');
  await expect(night).toHaveCount(0);
  // Results come without their branches, which opening one loads.
  await gates.click();
  await expect(page.getByLabel('Pull request #14')).toContainText('teal accent');
  await page.screenshot({ path: 'test-results/pull-filters.png' });
});
