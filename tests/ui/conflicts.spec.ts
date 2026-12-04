import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);
const original = (page: Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.conflictFile.text as string);

async function openConflict(page: Page, options: Record<string, unknown> = {}) {
  await openWorkspace(page, { operation: 'merge', conflicts: true, ...options });
  await page.getByRole('button', { name: 'src/Gate.tsx', exact: true }).click();
  return page.getByRole('region', { name: 'Conflict editor' });
}

test('resolves each conflict by choice and saves the exact result', async ({ page }) => {
  const editor = await openConflict(page);
  const save = editor.getByRole('button', { name: 'Save and mark resolved' });
  await expect(editor).toContainText('0 of 2 conflicts resolved');
  await expect(editor).toContainText('Current · HEAD');
  await expect(editor).toContainText('Incoming · feature/flight-board');
  await expect(save).toBeDisabled();

  await editor
    .getByRole('group', { name: 'Conflict 1 of 2' })
    .getByRole('button', { name: 'Use both' })
    .click();
  await expect(save).toBeDisabled();
  await editor
    .getByRole('group', { name: 'Conflict 2 of 2' })
    .getByRole('button', { name: 'Use incoming' })
    .click();
  await expect(editor).toContainText('2 of 2 conflicts resolved');
  await save.click();

  await expect(editor).toBeHidden();
  expect(await mutations(page)).toEqual([
    {
      action: 'conflict_resolve',
      paths: ['src/Gate.tsx'],
      value: "export const gates = [\n  'A1',\n  'B1',\n];\nexport const open = false;\n",
      expected: await original(page),
    },
  ]);
  await expect(page.locator('.operation-notice')).toContainText('Continue to finish the merge.');
});

test('hand edits start from the choices and must remove every marker', async ({ page }) => {
  const editor = await openConflict(page);
  await editor
    .getByRole('group', { name: 'Conflict 1 of 2' })
    .getByRole('button', { name: 'Use current' })
    .click();
  await editor.getByRole('button', { name: 'Edit by hand' }).click();
  const text = editor.getByRole('textbox', { name: 'Resolved contents of src/Gate.tsx' });
  await expect(text).toHaveValue(/'A1',\n\];\n<<<<<<< HEAD\n/);
  const save = editor.getByRole('button', { name: 'Save and mark resolved' });
  await expect(save).toBeDisabled();

  await text.fill("export const gates = ['A1'];\nexport const open = true;\n");
  await save.click();
  await expect(editor).toBeHidden();
  expect((await mutations(page))[0]).toMatchObject({
    action: 'conflict_resolve',
    value: "export const gates = ['A1'];\nexport const open = true;\n",
  });
});

test('a file deleted on one side is resolved by keeping or deleting it', async ({ page }) => {
  const editor = await openConflict(page, {
    conflictFile: { text: null, binary: false, tooLarge: false, ours: true, theirs: false },
  });
  await expect(editor).toContainText('The incoming side deleted this file');
  await expect(editor.getByRole('button', { name: 'Save and mark resolved' })).toHaveCount(0);
  await editor.getByRole('button', { name: 'Accept deletion (incoming)' }).click();
  await expect(page.getByRole('dialog')).toContainText('Delete src/Gate.tsx?');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(editor).toBeHidden();
  expect(await mutations(page)).toEqual([
    { action: 'conflict_take', value: 'theirs', paths: ['src/Gate.tsx'] },
  ]);
});
