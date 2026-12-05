/** Suppress browser chrome without interfering with the app's own context menus. */
export function installProductionWebviewGuards(target: EventTarget) {
  target.addEventListener('contextmenu', (event) => event.preventDefault(), true);
  target.addEventListener(
    'keydown',
    (event) => {
      const key = event as KeyboardEvent;
      const name = key.key.toLowerCase();
      const inspector =
        name === 'f12' ||
        (key.ctrlKey && key.shiftKey && ['i', 'j', 'c'].includes(name)) ||
        (key.metaKey && key.altKey && ['i', 'j', 'c'].includes(name));
      const source = (key.ctrlKey && name === 'u') || (key.metaKey && key.altKey && name === 'u');
      if (inspector || source) {
        key.preventDefault();
        key.stopImmediatePropagation();
      }
    },
    true,
  );
}
