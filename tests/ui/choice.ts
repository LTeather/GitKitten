import type { Locator } from '@playwright/test';

/** Wait for the dialog and sections around an element to stop moving. */
export const settled = (target: Locator) =>
  target.evaluate(async (node) => {
    const moving: Promise<unknown>[] = [];
    for (let parent = node.parentElement; parent; parent = parent.parentElement)
      if (parent.matches('dialog, .fold'))
        moving.push(...parent.getAnimations().map((animation) => animation.finished));
    await Promise.allSettled(moving);
  });

/** Choose through the same accessible menu the user sees. */
export async function chooseChoice(trigger: Locator, value: string) {
  // Playwright scrolls while it waits for a moving dialog, and scrolling closes menus.
  await settled(trigger);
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
