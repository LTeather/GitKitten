import { expect, test, type Locator } from '@playwright/test';
import { openWorkspace } from './workspace';

async function expectCentered(labels: Locator) {
  const measurements = await labels.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = range.getBoundingClientRect();
      return {
        value: element.textContent,
        horizontal: Math.abs(text.x + text.width / 2 - box.x - box.width / 2),
        vertical: Math.abs(text.y + text.height / 2 - box.y - box.height / 2),
      };
    }),
  );
  expect(measurements.length).toBeGreaterThan(0);
  for (const label of measurements) {
    expect(label.horizontal, label.value ?? '').toBeLessThanOrEqual(1);
    expect(label.vertical, label.value ?? '').toBeLessThanOrEqual(2);
  }
}

for (const colorScheme of ['dark', 'light'] as const) {
  test(`count badges and tag labels centre their text in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openWorkspace(page);
    await expectCentered(page.locator('.badge:visible, .ref-label:visible'));
    await page.getByRole('button', { name: /Add live departure status/ }).click();
    const changed = page.locator('.commit-inspector .section-heading b');
    await expect(changed).toHaveText('1');
    // Exercise the reported label with short, multi-digit and loading values.
    for (const text of ['5', '12', '123', '…']) {
      await changed.evaluate((element, text) => {
        element.textContent = text;
      }, text);
      await expectCentered(changed);
    }
    await changed.evaluate((element) => {
      element.textContent = '1';
    });
    await page.screenshot({ path: `test-results/labels-${colorScheme}-commit.png` });
    await page.getByRole('button', { name: 'Show working changes' }).click();
    await page.getByRole('tab', { name: 'Repository', exact: true }).click();
    await expectCentered(page.locator('.section-heading b:visible, .badge:visible'));
    await page.getByRole('button', { name: 'Pull requests', exact: true }).click();
    await page.getByRole('button', { name: 'A better flight board' }).click();
    await expect(page.locator('.pr-state')).toBeVisible();
    await expectCentered(page.locator('.pr-state, .pr-detail .section-heading b'));
    await page.screenshot({ path: `test-results/labels-${colorScheme}-pull.png` });
  });
}
