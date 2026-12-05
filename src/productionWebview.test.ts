import { describe, expect, it } from 'vitest';
import { installProductionWebviewGuards } from './productionWebview';

function keyboard(key: string, modifiers: Partial<KeyboardEvent> = {}) {
  return Object.assign(new Event('keydown', { cancelable: true }), { key, ...modifiers });
}

describe('production webview guards', () => {
  it('cancels the native context menu and still lets app menus handle the event', () => {
    const target = new EventTarget();
    installProductionWebviewGuards(target);
    let opened = false;
    target.addEventListener('contextmenu', () => {
      opened = true;
    });
    const event = new Event('contextmenu', { cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(opened).toBe(true);
  });

  it('blocks inspection and source shortcuts on Windows/Linux and macOS', () => {
    const target = new EventTarget();
    installProductionWebviewGuards(target);
    for (const event of [
      keyboard('F12'),
      ...['I', 'j', 'C'].map((key) => keyboard(key, { ctrlKey: true, shiftKey: true })),
      ...['i', 'J', 'c'].map((key) => keyboard(key, { metaKey: true, altKey: true })),
      keyboard('u', { ctrlKey: true }),
      keyboard('u', { metaKey: true, altKey: true }),
    ]) {
      let reachedApp = false;
      target.addEventListener(
        'keydown',
        () => {
          reachedApp = true;
        },
        { once: true },
      );
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(reachedApp).toBe(false);
    }
  });

  it('preserves normal editing and app shortcuts', () => {
    const target = new EventTarget();
    installProductionWebviewGuards(target);
    for (const event of [
      keyboard('c', { ctrlKey: true }),
      keyboard('v', { metaKey: true }),
      keyboard('i'),
      keyboard('F5'),
      keyboard('Tab'),
      keyboard('Escape'),
    ]) {
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });
});
