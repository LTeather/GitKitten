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

for (const theme of ['dark', 'light'] as const) {
  test(`three-way syntax stays safe and saves exact edits in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const base = 'export const Gate = () => <section>Base</section>;\n';
    const current = 'export const Gate = () => <section>Current</section>;\n';
    const incoming = 'export const Gate = () => <section>Incoming</section>;\n';
    const marked = `<<<<<<< HEAD\n${current}=======\n${incoming}>>>>>>> incoming\n`;
    const editor = await openConflict(page, {
      conflictFile: {
        text: marked,
        binary: false,
        tooLarge: false,
        ours: true,
        theirs: true,
        versions: { base, current, incoming },
      },
    });
    await editor.getByRole('button', { name: 'Three-way view' }).click();
    for (const side of ['base', 'current', 'incoming']) {
      const pane = editor.getByRole('region', { name: `${side} version`, exact: true });
      await expect(pane.locator('.hljs-keyword').first()).toBeVisible();
      await expect(pane.locator('.line-number').first()).toHaveText('1');
      await expect(pane.locator('.source-line.merge-line-conflict')).toHaveCount(1);
    }
    await expect(editor.getByLabel('Diff highlight legend')).toContainText('Overlap / unresolved');
    const filename = (await editor.locator('.conflict-file-name').boundingBox())!;
    const legend = (await editor.getByLabel('Diff highlight legend').boundingBox())!;
    expect(legend.x - filename.x - filename.width).toBeGreaterThanOrEqual(20);
    expect(Math.abs(legend.y + legend.height / 2 - filename.y - filename.height / 2)).toBeLessThan(
      2,
    );
    const textBottoms = await editor.locator('.conflict-file-topline').evaluate((row) => {
      const bottom = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().bottom;
      };
      return {
        filename: bottom(row.querySelector('.conflict-file-name')!),
        labels: [...row.querySelectorAll('.merge-legend span')].map(bottom),
      };
    });
    for (const bottom of textBottoms.labels)
      expect(Math.abs(bottom - textBottoms.filename)).toBeLessThan(1);
    await expect(editor.locator('.code-editor-line-backgrounds .merge-line-conflict')).toHaveCount(
      5,
    );
    const save = editor.getByRole('button', { name: 'Save and mark resolved' });
    await expect(save).toBeDisabled();
    const result = editor.getByRole('textbox', { name: /Resolved contents/ });
    const resolved =
      "// A resolved gate\nconst markup = '<img src=x onerror=doNotExecute()>';\nexport const Gate = () => <section>{markup}</section>;\n";
    await result.fill(resolved);
    await expect(editor.locator('.code-editor-line-backgrounds .merge-line-conflict')).toHaveCount(
      0,
    );
    await expect(editor.locator('.code-editor-line-backgrounds .merge-line-modified')).toHaveCount(
      3,
    );
    await expect(editor.locator('.code-editor-highlight .hljs-comment')).toBeVisible();
    await expect(editor.locator('.code-editor-highlight .hljs-string')).toBeVisible();
    await expect(editor.locator('.code-editor-highlight img')).toHaveCount(0);
    await expect(save).toBeEnabled();
    await page.screenshot({ path: `test-results/three-way-syntax-${theme}.png` });
    await editor
      .locator('.diff-heading')
      .screenshot({ path: `test-results/merge-header-${theme}.png` });
    await save.click();
    expect((await mutations(page))[0]).toEqual({
      action: 'conflict_resolve',
      paths: ['src/Gate.tsx'],
      value: resolved,
      expected: marked,
    });
  });
}

test('merge highlights distinguish added, modified and removed lines without changing saves', async ({
  page,
}) => {
  const base = 'export const unchanged = 0;\nexport const old = 1;\nexport const tail = 2;\n';
  const current =
    'export const unchanged = 0;\nexport const updated = 1;\nexport const tail = 2;\nexport const added = 3;\n';
  const marked = `<<<<<<< HEAD\n${current}=======\n${base}>>>>>>> incoming\n`;
  const editor = await openConflict(page, {
    conflictFile: {
      text: marked,
      binary: false,
      tooLarge: false,
      ours: true,
      theirs: true,
      versions: { base, current, incoming: base },
    },
  });
  await editor.getByRole('button', { name: 'Three-way view' }).click();
  const source = editor.getByRole('region', { name: 'current version', exact: true });
  await expect(source.locator('.source-line.merge-line-modified')).toHaveCount(1);
  await expect(source.locator('.source-line.merge-line-added')).toHaveCount(1);
  await expect(source.locator('.source-line.merge-line-conflict')).toHaveCount(0);
  await expect(
    editor
      .getByRole('region', { name: 'base version', exact: true })
      .locator('.source-line.merge-line-removed'),
  ).toHaveCount(1);
  const result = editor.getByRole('textbox', { name: /Resolved contents/ });
  await result.fill(current);
  await expect(editor.locator('.code-editor-line-backgrounds .merge-line-modified')).toHaveCount(1);
  await expect(editor.locator('.code-editor-line-backgrounds .merge-line-added')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/three-way-diff-colours.png' });
  await editor.getByRole('button', { name: 'Save and mark resolved' }).click();
  expect((await mutations(page))[0]).toMatchObject({ value: current, expected: marked });
});

test('syntax and line numbers follow scrolling in the editable result', async ({ page }) => {
  const editor = await openConflict(page);
  await editor.getByRole('button', { name: 'Edit by hand' }).click();
  const input = editor.getByRole('textbox', { name: /Resolved contents/ });
  const text = Array.from(
    { length: 200 },
    (_, i) => `export const gate${i + 1} = '${'a'.repeat(160)}';`,
  ).join('\n');
  await input.fill(text);
  await input.press('Control+End');
  await expect(
    editor.locator('.code-editor-highlight code').filter({ hasText: 'gate200 =' }),
  ).toBeVisible();
  const scroll = await input.evaluate((node: HTMLTextAreaElement) => ({
    top: node.scrollTop,
    left: node.scrollLeft,
    y: node.getBoundingClientRect().y,
  }));
  expect(scroll.top).toBeGreaterThan(0);
  const line = editor.locator('.code-editor-highlight code').filter({ hasText: 'gate200 =' });
  await expect
    .poll(async () =>
      Math.abs((await line.boundingBox())!.y - (scroll.y + 12 + 199 * 20 - scroll.top)),
    )
    .toBeLessThan(2);
  await input.press('End');
  await input.press('!');
  await expect(input).toHaveValue(text + '!');
});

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
