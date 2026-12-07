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
  // Scroll first, and let its event pass, so that clicking does not scroll.
  await trigger.evaluate(async (node) => {
    node.scrollIntoView({ block: 'center' });
    for (let frame = 0; frame < 2; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  await trigger.click();
  await trigger
    .page()
    .getByRole('menu')
    .locator(`[data-value=${JSON.stringify(value)}]`)
    .click();
}
