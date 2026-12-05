import type { Locator } from '@playwright/test';

/** Choose through the same accessible menu the user sees. */
export async function chooseChoice(trigger: Locator, value: string) {
  await trigger.click();
  await trigger
    .page()
    .getByRole('menu')
    .locator(`[data-value=${JSON.stringify(value)}]`)
    .click();
}
