import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './workspace';

const mutations = (page: Page) => page.evaluate(() => (window as any).__gitkittenTest.mutations);
const original = (page: Page) =>
  page.evaluate(() => (window as any).__gitkittenTest.conflictFile.text as string);

test('merge navigation cycles unresolved blocks, synchronizes panes and toggles word highlights', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const lines = Array.from({ length: 180 }, (_, i) => `export const row${i} = ${i};\n`);
  const base = lines.join('');
  const current = lines
    .map((line, i) => (i === 30 || i === 110 ? line.replace(' = ', ' = 10 + ') : line))
    .join('');
  const incoming = lines
    .map((line, i) => (i === 30 || i === 110 ? line.replace(' = ', ' = 20 + ') : line))
    .join('');
  const text = lines
    .map((line, i) =>
      i === 30 || i === 110
        ? `<<<<<<< HEAD\n${line.replace(' = ', ' = 10 + ')}=======\n${line.replace(' = ', ' = 20 + ')}>>>>>>> incoming\n`
        : line,
    )
    .join('');
  const editor = await openConflict(page, {
    conflictFile: {
      text,
      binary: false,
      tooLarge: false,
      ours: true,
      theirs: true,
      versions: { base, current, incoming },
    },
  });
  // Three-way is where the editor starts when Git has all three versions.
  await expect(editor.getByRole('button', { name: 'Conflict choices', exact: true })).toBeVisible();
  await editor.getByRole('button', { name: 'Next unresolved', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Unresolved conflict 1 of 2');
  await expect
    .poll(() =>
      editor.getByRole('textbox', { name: /Resolved contents/ }).evaluate((node) => node.scrollTop),
    )
    .toBeGreaterThan(500);
  await expect(
    editor
      .getByRole('region', { name: 'current version', exact: true })
      .locator('.word-change')
      .first(),
  ).toBeVisible();
  await editor.getByRole('checkbox', { name: 'Word highlights', exact: true }).uncheck();
  await expect(editor.locator('.word-change')).toHaveCount(0);
  await editor.getByRole('checkbox', { name: 'Word highlights', exact: true }).check();
  await editor.getByRole('button', { name: 'Next unresolved', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Unresolved conflict 2 of 2');
  await page.screenshot({ path: 'test-results/merge-navigation.png' });
  await editor.getByRole('button', { name: 'Next unresolved', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Unresolved conflict 1 of 2');
  const source = editor
    .getByRole('region', { name: 'base version', exact: true })
    .locator('.numbered-source');
  await source.click();
  await source.evaluate((node) => (node.scrollTop = 1400));
  await expect
    .poll(() =>
      editor
        .getByRole('region', { name: 'current version', exact: true })
        .locator('.numbered-source')
        .evaluate((node) => node.scrollTop),
    )
    .toBe(1400);
  await editor.getByRole('checkbox', { name: 'Sync scrolling', exact: true }).uncheck();
  const before = await editor
    .getByRole('region', { name: 'current version', exact: true })
    .locator('.numbered-source')
    .evaluate((node) => node.scrollTop);
  await source.click();
  await source.evaluate((node) => (node.scrollTop = 2000));
  await expect(
    editor
      .getByRole('region', { name: 'current version', exact: true })
      .locator('.numbered-source'),
  ).toHaveJSProperty('scrollTop', before);
  await editor.getByRole('textbox', { name: /Resolved contents/ }).fill(current);
  await expect(editor.getByRole('button', { name: 'Next unresolved', exact: true })).toBeDisabled();
  expect(errors).toEqual([]);
});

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
    // Three-way is where the editor starts when Git has all three versions.
    await expect(
      editor.getByRole('button', { name: 'Conflict choices', exact: true }),
    ).toBeVisible();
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
    for (const button of await editor.locator('.diff-heading > button').all()) {
      const bounds = (await button.boundingBox())!;
      expect(Math.abs(legend.y + legend.height / 2 - bounds.y - bounds.height / 2)).toBeLessThan(1);
    }
    const fileBlock = (await editor.locator('.conflict-file-heading').boundingBox())!;
    expect(
      Math.abs(fileBlock.y + fileBlock.height / 2 - legend.y - legend.height / 2),
    ).toBeLessThan(1);
    const subtitle = (await editor.locator('.conflict-file-heading > span').boundingBox())!;
    expect(subtitle.y - filename.y - filename.height).toBeCloseTo(2, 0);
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
  // Three-way is where the editor starts when Git has all three versions.
  await expect(editor.getByRole('button', { name: 'Conflict choices', exact: true })).toBeVisible();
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

test('explains the sides, orders both, edits one conflict and settles the rest', async ({
  page,
}) => {
  const editor = await openConflict(page);
  const guide = editor.getByRole('group', { name: 'Conflicts', exact: true });
  await expect(guide).toContainText(
    /Current is .+, your branch\. Incoming is the branch being merged in \(feature\/flight-board\)\./,
  );
  await guide.getByRole('button', { name: 'Next conflict' }).click();
  await expect(guide).toContainText('Conflict 2 of 2');
  await expect(editor.getByRole('group', { name: 'Conflict 2 of 2' })).toBeFocused();

  // Both sides, then the other way round.
  const first = editor.getByRole('group', { name: 'Conflict 1 of 2' });
  await first.getByRole('button', { name: 'Use both' }).click();
  await expect(first).toContainText('Result: current, then incoming');
  await first.getByRole('button', { name: 'Put incoming first' }).click();
  await expect(first).toContainText('Result: incoming, then current');

  // One conflict written by hand, starting from both sides; markers keep it open.
  const second = editor.getByRole('group', { name: 'Conflict 2 of 2' });
  await second.getByRole('button', { name: 'Edit', exact: true }).click();
  const own = second.getByRole('textbox', { name: 'Result: your own text' });
  await expect(own).not.toHaveValue('');
  await own.fill('=======\n');
  await expect(second).toContainText('Remove the conflict markers');
  await expect(editor).toContainText('1 of 2 conflicts resolved');
  await own.fill("export const open = 'soon';\n");
  await expect(editor).toContainText('2 of 2 conflicts resolved');

  await editor.getByRole('button', { name: 'Save and mark resolved' }).click();
  await expect(editor).toBeHidden();
  const [saved] = await mutations(page);
  expect(saved.value).toContain("export const open = 'soon';\n");
  expect(saved.value.indexOf("'B1'")).toBeLessThan(saved.value.indexOf("'A1'"));
});

test('settles every open conflict with one side, keeping choices already made', async ({
  page,
}) => {
  const editor = await openConflict(page);
  await editor
    .getByRole('group', { name: 'Conflict 1 of 2' })
    .getByRole('button', { name: 'Use current' })
    .click();
  await editor.getByRole('button', { name: 'Incoming for the rest' }).click();
  await expect(editor).toContainText('2 of 2 conflicts resolved');
  await expect(
    editor
      .getByRole('group', { name: 'Conflict 1 of 2' })
      .getByRole('button', { name: 'Use current' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    editor
      .getByRole('group', { name: 'Conflict 2 of 2' })
      .getByRole('button', { name: 'Use incoming' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(editor.getByRole('button', { name: /Use whole current file/ })).toBeVisible();
});
