import { expect, test } from '@playwright/test';
import { openWorkspace } from './workspace';

test('production guards suppress browser menus and inspection while preserving app menus', async ({
  page,
}, testInfo) => {
  await openWorkspace(page);
  // Exercise the production handlers against mocked desktop IPC in a real DOM.
  await page.evaluate(async () => {
    const modulePath = '/src/productionWebview.ts';
    const { installProductionWebviewGuards } = await import(modulePath);
    installProductionWebviewGuards(window);
  });
  expect(
    await page.evaluate(() => {
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(menu);
      return menu.defaultPrevented;
    }),
  ).toBe(true);
  for (const shortcut of [
    'F12',
    'Control+Shift+I',
    'Control+Shift+J',
    'Control+Shift+C',
    'Control+u',
    'Meta+Alt+i',
  ]) {
    await page.evaluate(() => {
      (window as any).__inspectionKey = null;
      window.addEventListener('keydown', (event) => {
        if (['f12', 'i', 'j', 'c', 'u'].includes(event.key.toLowerCase()))
          (window as any).__inspectionKey = event.key;
      });
    });
    await page.keyboard.press(shortcut);
    expect(await page.evaluate(() => (window as any).__inspectionKey)).toBeNull();
  }
  await page.getByRole('button', { name: /Add live departure status/ }).click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Create branch from commit…' })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('production-context-menu.png') });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});
