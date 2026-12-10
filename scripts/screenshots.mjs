// Captures the README and user-guide screenshots from the browser sandbox.
//
//   npm run dev                      (in another terminal)
//   node scripts/screenshots.mjs     (all of them, into docs/images/)
//   node scripts/screenshots.mjs actions history
//
// Every capture uses a fresh browser context with Dark mode and the Default accent,
// reduced motion, and no requests outside the local server. See docs/screenshots.md.
import { chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../docs/images/', import.meta.url));
const APP = process.env.GITKITTEN_URL ?? 'http://127.0.0.1:1420';
const DEFAULT_ACCENT = '#ad98ff';

/** A signed-in sandbox with the sample repository open, in Dark mode. */
async function open(browser, width = 1600, height = 1100) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    reducedMotion: 'reduce',
  });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(APP);
  await expect(page.getByText('Browser sandbox.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();

  // The app follows the system theme until told otherwise.
  await page
    .getByRole('button', { name: /Account menu/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name: /Settings/ }).click();
  const settings = page.getByRole('dialog').first();
  await settings
    .getByRole('button', { name: /^Theme/ })
    .first()
    .click();
  await page.getByRole('menu').locator('[data-value="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const accent = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue('--accent-fill').trim().toLowerCase(),
  );
  if (accent !== DEFAULT_ACCENT) throw new Error(`Expected the Default accent, found ${accent}`);
  // Let the appearance save finish before closing Settings.
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  return { context, page, errors };
}

async function capture({ page, errors }, name) {
  await page.mouse.move(2, 600);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  if (errors.length) throw new Error(`${name}: page errors\n${errors.join('\n')}`);
  await page.screenshot({ path: `${OUT}${name}.png`, animations: 'disabled' });
  console.log(`docs/images/${name}.png`);
}

const repositoryTab = (page) => page.getByRole('tab', { name: 'Repository', exact: true });

const views = {
  async workspace(browser) {
    const view = await open(browser);
    await capture(view, 'workspace');
    return view;
  },

  async 'split-diff'(browser) {
    const view = await open(browser);
    const { page } = view;
    await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
    await page
      .getByRole('region', { name: 'File diff' })
      .getByRole('button', { name: 'Split diff', exact: true })
      .click();
    await capture(view, 'split-diff');
    return view;
  },

  async history(browser) {
    const view = await open(browser);
    const { page } = view;
    await repositoryTab(page).click();
    await page.getByRole('button', { name: 'Filter history by author or date' }).click();
    await page.getByRole('group', { name: 'Filter history' }).getByRole('button').first().click();
    await page.getByRole('menu').locator('[data-value="Demo Kitten"]').click();
    // The search bar counts what the filter leaves in the loaded commits.
    await expect(page.getByText(/in [\d,]+ loaded commits/)).toBeVisible();
    await capture(view, 'history');
    return view;
  },

  async 'pull-request'(browser) {
    const view = await open(browser, 1600, 1450);
    const { page } = view;
    await repositoryTab(page).click();
    await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
    await page.getByRole('button', { name: 'Light up the gates' }).click();
    const detail = page.getByLabel('Pull request #14');
    await expect(detail.getByText('Should the arrivals board get the same teal?')).toBeVisible();
    // Widen the sidebar from 340 to 560 pixels.
    const handle = await page.getByRole('separator', { name: 'Resize sidebar' }).boundingBox();
    const y = handle.y + handle.height / 2;
    await page.mouse.move(handle.x + handle.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 220, y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    await capture(view, 'pull-request');
    return view;
  },

  async actions(browser) {
    const view = await open(browser);
    const { page } = view;
    await repositoryTab(page).click();
    await page.getByRole('button', { name: 'View actions', exact: true }).click();
    await page
      .getByRole('button', { name: /Live departure board/ })
      .first()
      .click();
    await expect(page.getByLabel('Workflow run 41')).toContainText('Failed at');
    await capture(view, 'actions');
    return view;
  },

  async 'merge-editor'(browser) {
    const view = await open(browser, 1920, 1100);
    const { page } = view;
    await repositoryTab(page).click();
    await page
      .getByRole('button', { name: 'Stash changes including untracked files', exact: true })
      .click();
    await page.getByRole('textbox').last().fill('Before merging');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('On main: Before merging')).toBeVisible();
    await page
      .locator('.branch-row', { hasText: 'feature/flight-board' })
      .first()
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Merge feature/flight-board into main…' }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('.operation-notice')).toContainText('Merge in progress');
    await page.getByRole('button', { name: 'src/components/FlightBoard.tsx', exact: true }).click();
    // A fresh browser opens conflicts in the three-way view.
    await expect(
      page
        .getByRole('region', { name: 'Conflict editor' })
        .getByRole('button', { name: 'Conflict choices', exact: true }),
    ).toBeVisible();
    await capture(view, 'merge-editor');
    return view;
  },
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in views));
if (unknown.length) {
  console.error(
    `Unknown view: ${unknown.join(', ')}. Choose from ${Object.keys(views).join(', ')}.`,
  );
  process.exit(1);
}

const browser = await chromium.launch();
try {
  for (const [name, take] of Object.entries(views)) {
    if (wanted.length && !wanted.includes(name)) continue;
    const view = await take(browser);
    await view.context.close();
  }
} finally {
  await browser.close();
}
