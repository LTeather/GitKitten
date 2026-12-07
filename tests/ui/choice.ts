import type { Locator } from '@playwright/test';

/** Choose through the same accessible menu the user sees. */
export async function chooseChoice(trigger: Locator, value: string) {
  // Playwright scrolls while it waits for a moving dialog, and scrolling closes menus.
  await trigger.evaluate((node) =>
    Promise.allSettled(
      node
        .closest('dialog')
        ?.getAnimations()
        .map((animation) => animation.finished) ?? [],
    ),
  );
  await trigger.click();
  await trigger
    .page()
    .getByRole('menu')
    .locator(`[data-value=${JSON.stringify(value)}]`)
    .click();
}
