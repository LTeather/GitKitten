import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await page.getByRole('button', { name: /Open a repository/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}
const commitAll = async (page: Page, summary: string) => {
  await page.getByRole('textbox', { name: 'Commit summary' }).fill(summary);
  await page.getByRole('button', { name: /^Commit \d+ files? to / }).click();
};

test('a new commit is highlighted once, and a clean tree shows the kitten', async ({ page }) => {
  await openSample(page);
  await expect(page.locator('.commit-row.arrived')).toHaveCount(0);
  await commitAll(page, 'Fresh from the oven');
  await expect(page.locator('.commit-row.arrived')).toHaveCount(1);
  await expect(page.locator('.commit-row.arrived')).toContainText('Fresh from the oven');
  await expect(page.locator('.changes-clean .sleeping-kitten')).toBeVisible();
  const artwork = page.locator('.changes-clean .sleeping-kitten img');
  await expect(artwork).toHaveAttribute('src', '/brand/gitkitten-sleeping.png');
  await expect
    .poll(() => artwork.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(672);
  await expect(page.locator('.changes-clean .sleeping-kitten > .kitten-z')).toHaveCount(3);
  await expect(page.locator('.commit-row.arrived')).toHaveCount(0);
});

test('the kitten and all three sleep marks keep moving beyond 32 seconds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openSample(page);
  await commitAll(page, 'Still sleeping');
  const frames = await page.locator('.changes-clean .sleeping-kitten').evaluate((kitten) => {
    const animations = kitten.getAnimations({ subtree: true });
    const parts = [...kitten.children];
    const frameAt = (time: number) => {
      animations.forEach((animation) => {
        animation.pause();
        animation.currentTime = time;
      });
      return parts.map((part) => {
        const style = getComputedStyle(part);
        return { transform: style.transform, opacity: style.opacity };
      });
    };
    const start = frameAt(40_000);
    const end = frameAt(42_000);
    const overlaps = [];
    const aligned = [];
    const opacities: number[][] = [[], [], []];
    const cycle = parseFloat(getComputedStyle(parts[1]).animationDuration) * 1000;
    for (let time = 40_000; time <= 40_000 + cycle; time += 100) {
      const frame = frameAt(time);
      frame.slice(1).forEach((mark, i) => opacities[i].push(Number(mark.opacity)));
      const marks = parts.slice(1).map((part) => part.getBoundingClientRect());
      const trail = [...marks].sort((a, b) => a.left - b.left);
      aligned.push(trail.some((mark, i) => i > 0 && trail[i - 1].top - mark.top < 10));
      overlaps.push(
        marks.some((mark, i) =>
          marks
            .slice(i + 1)
            .some(
              (other) =>
                mark.left < other.right &&
                mark.right > other.left &&
                mark.top < other.bottom &&
                mark.bottom > other.top,
            ),
        ),
      );
    }
    return {
      start,
      end,
      overlaps,
      aligned,
      fades: opacities.map((values) => ({ min: Math.min(...values), max: Math.max(...values) })),
      active: animations.map(
        (animation) => animation.effect?.getComputedTiming().progress !== null,
      ),
    };
  });
  expect(frames.active).toHaveLength(4);
  expect(frames.active.every(Boolean)).toBe(true);
  expect(frames.overlaps.some(Boolean)).toBe(false);
  expect(frames.aligned.some(Boolean)).toBe(false);
  for (const fade of frames.fades) {
    expect(fade.min).toBeLessThan(0.05);
    expect(fade.max).toBeGreaterThan(0.95);
  }
  for (let i = 0; i < 4; i++) expect(frames.start[i]).not.toEqual(frames.end[i]);
});

test('filtering history does not highlight the commits it shows', async ({ page }) => {
  await openSample(page);
  await page.evaluate(() => {
    const seen = window as unknown as { arrivals: number };
    seen.arrivals = 0;
    new MutationObserver(() => {
      seen.arrivals += document.querySelectorAll('.commit-row.arrived').length;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const rows = page.locator('.commit-row');
  const all = await rows.count();
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
  const branch = page.locator('.branch-row', { hasText: 'feature/flight-board' }).first();
  await branch.click();
  await expect.poll(() => rows.count()).not.toBe(all);
  await page.getByRole('button', { name: /^All history/ }).click();
  await expect.poll(() => rows.count()).toBe(all);
  expect(await page.evaluate(() => (window as unknown as { arrivals: number }).arrivals)).toBe(0);
});

test('the tab highlight follows the active GitHub tab', async ({ page }) => {
  await openSample(page);
  await page.getByRole('tab', { name: 'Branches', exact: true }).click();
  await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
  const bar = page.locator('.tab-bar');
  for (const name of ['Issues', 'Repositories', 'Actions']) {
    await bar.getByRole('button', { name, exact: true }).click();
    const tab = await bar.getByRole('button', { name, exact: true }).boundingBox();
    await expect
      .poll(async () => {
        const box = await bar.locator('.tab-highlight').boundingBox();
        return Math.abs(box!.x - tab!.x) + Math.abs(box!.width - tab!.width);
      })
      .toBeLessThan(2);
  }
});

test('pressing the very edge of a shrinking button still clicks it', async ({ page }) => {
  await openSample(page);
  await page.getByRole('textbox', { name: 'Commit summary' }).fill('From the edge');
  const box = await page.getByRole('button', { name: /^Commit \d+ files? to / }).boundingBox();
  await page.mouse.move(box!.x + 1, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(page.getByText('No local changes.')).toBeVisible();
});

test('reduced motion turns animations off but keeps the toast countdown', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openSample(page);
  await commitAll(page, 'Quietly');
  await expect(page.locator('.kitten-body')).toHaveCSS('animation-duration', '0.001s');
  await expect(page.locator('.kitten-body')).toHaveCSS('animation-iteration-count', '1');
  for (const mark of await page.locator('.sleeping-kitten > .kitten-z').all()) {
    await expect(mark).toHaveCSS('animation-duration', '0.001s');
    await expect(mark).toHaveCSS('animation-iteration-count', '1');
  }
  await expect(page.locator('.toast-progress').first()).not.toHaveCSS(
    'animation-duration',
    '0.001s',
  );
});

test('a menu opened while its dialog is still appearing stays open and in place', async ({
  page,
}) => {
  await page.goto('/');
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const trigger = page.locator('.github-server').getByRole('button', { name: 'Server' });
  await settings.click();
  await page.waitForTimeout(400);
  const box = (await trigger.boundingBox())!;
  await page.keyboard.press('Escape');
  // Hold the dialog early in its animation, then click where the trigger will be.
  await page.addStyleTag({
    content: '.modal[open] { animation-play-state: paused; animation-delay: -0.03s }',
  });
  await settings.click();
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
  const menu = page.locator('.choice-menu');
  await page.waitForTimeout(300);
  await expect(menu).toBeVisible();
  const placed = (await menu.boundingBox())!;
  expect(Math.abs(placed.x - box.x)).toBeLessThan(2);
  expect(Math.abs(placed.y - (box.y + box.height + 6))).toBeLessThan(12);
});

test('the Reduced motion switch follows the system, then overrides it and is remembered', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openWorkspace(page);
  const html = page.locator('html');
  const toggle = page.getByRole('switch', { name: 'Reduced motion' });
  const openSettings = async () => {
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
  };
  await openSettings();
  await expect(toggle).not.toBeChecked();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(toggle).toBeChecked();
  await expect(html).toHaveAttribute('data-motion', 'reduced');

  await toggle.click();
  await expect(page.getByText('Appearance saved.', { exact: true })).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(html).toHaveAttribute('data-motion', 'full');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await toggle.click();
  await expect(html).toHaveAttribute('data-motion', 'reduced');
  await expect(page.locator('.modal')).toHaveCSS('animation-duration', '0.001s');
  await page.locator('.modal').screenshot({ path: 'test-results/reduced-motion.png' });

  await page.reload();
  await expect(html).toHaveAttribute('data-motion', 'reduced');
  await openSettings();
  await expect(toggle).toBeChecked();
});

test('a closed dialog is gone at once while a lifeless copy fades out', async ({ page }) => {
  await page.goto('/');
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('.modal')).toHaveCount(1);
  const open = await page.locator('.modal').boundingBox();
  await page.screenshot({ path: 'test-results/dialog-open.png' });
  // Hold the copy at its first frame, where it must match the dialog it replaces.
  const hold = await page.addStyleTag({
    content: '.modal.closing, .modal.closing::backdrop { animation-play-state: paused !important }',
  });
  await page.keyboard.press('Escape');
  const copy = page.locator('.modal.closing');
  await expect(copy).toBeVisible();
  expect(await copy.boundingBox()).toEqual(open);
  await page.screenshot({ path: 'test-results/dialog-closing.png' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await hold.evaluate((node) => (node as Element).remove());

  // The page is usable straight away: reopening does not wait for the copy.
  await settings.click();
  await page.keyboard.press('Escape');
  await settings.click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0, { timeout: 100 });
});

/** Where every element of a dialog is and how it looks. */
const looks = (page: Page, selector: string) =>
  page.locator(selector).evaluate((dialog) =>
    [dialog, ...dialog.querySelectorAll('*')]
      .filter((node) => !node.closest('.choice-menu, .app-tooltip'))
      .map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return [
          `${node.tagName}.${(node.getAttribute('class') ?? '').replace(' closing', '')}`,
          ...[x, y, width, height].map(Math.round),
          style.display,
          style.fontSize,
          style.fontWeight,
          style.padding,
        ].join(' ');
      }),
  );

for (const [name, open] of Object.entries<(page: Page) => Promise<void>>({
  'stashed changes': async (page) => {
    await page.getByText('Stashed changes', { exact: true }).click();
    await expect(page.locator('.stash-dialog .loading-message')).toHaveCount(0);
  },
  'job log': async (page) => {
    await page.getByRole('tab', { name: 'Branches', exact: true }).click();
    await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
    await page.locator('.tab-bar').getByRole('button', { name: 'Actions', exact: true }).click();
    await page.locator('.github-panel').getByRole('button', { name: /fail/i }).first().click();
    await page.getByRole('button', { name: /log/i }).first().click();
    await expect(page.locator('.log-dialog .loading-message')).toHaveCount(0);
  },
  'activity log': async (page) => {
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: /Activity/ }).click();
  },
  remotes: async (page) => {
    await page.getByLabel('Sync options').click();
    await page.getByRole('button', { name: 'Manage remotes…' }).click();
  },
  clone: async (page) => {
    await page.locator('.repo-picker > summary').click();
    await page.getByRole('button', { name: 'Clone repository…' }).click();
    await expect(page.locator('.clone-dialog .loading-message')).toHaveCount(0);
  },
})) {
  test(`the ${name} dialog keeps its look while it closes`, async ({ page }) => {
    await openSample(page);
    await open(page);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(500);
    await page.addStyleTag({
      content:
        '.modal.closing, .modal.closing::backdrop { animation-play-state: paused !important }',
    });
    const before = await looks(page, '.modal[open]');
    // Read the copy as soon as it appears: it removes itself shortly after.
    await page.keyboard.press('Escape');
    expect(await looks(page, '.modal.closing')).toEqual(before);
  });
}
