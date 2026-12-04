import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('the diff panel can be dragged taller or shorter and remembers its height', async ({
  page,
}) => {
  await openWorkspace(page, { mode: 'syntax-preview' });
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  const diff = page.getByRole('region', { name: 'File diff' });
  const handle = page.getByRole('separator', { name: 'Resize diff' });
  const height = async () => (await diff.boundingBox())!.height;
  const before = await height();

  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 100, { steps: 5 });
  await page.mouse.up();
  expect(await height()).toBeCloseTo(before + 100, -1);

  await handle.focus();
  await page.keyboard.press('ArrowDown');
  expect(await height()).toBeCloseTo(before + 76, -1);

  // Dragging far down stops at the minimum height.
  const moved = (await handle.boundingBox())!;
  await page.mouse.move(moved.x + 20, moved.y + 2);
  await page.mouse.down();
  await page.mouse.move(moved.x + 20, moved.y + 2000, { steps: 5 });
  await page.mouse.up();
  expect(await height()).toBe(170);

  await page.getByRole('button', { name: 'Close diff' }).click();
  await expect(handle).toBeHidden();
  await page.getByRole('button', { name: 'src/Settings.tsx', exact: true }).click();
  expect(await height()).toBe(170);
  await page.screenshot({ path: 'test-results/diff-resize.png' });
});
