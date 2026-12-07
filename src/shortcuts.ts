import { isTauri } from '@tauri-apps/api/core';
import { inSandbox } from './sandbox/flag';

export const shortcuts = {
  open: { key: 'o', label: 'Open repository', keys: 'O' },
  refresh: { key: 'r', label: 'Refresh repository', keys: 'R' },
  find: { key: 'f', label: 'Find in history', keys: 'F' },
  commit: { key: 'Enter', label: 'Submit commit or dialog form', keys: 'Enter' },
  branch: { key: 'b', label: 'Switch branch', keys: 'B' },
  newBranch: { key: 'n', shift: true, label: 'New branch', keys: 'Shift+N' },
  push: { key: 'p', label: 'Push / publish branch', keys: 'P' },
  pull: { key: 'p', shift: true, label: 'Pull', keys: 'Shift+P' },
  undo: { key: 'z', label: 'Undo last operation', keys: 'Z' },
  help: { key: '/', label: 'Keyboard shortcuts', keys: '/' },
} as const;

/** On macOS the desktop app has a menu bar, which handles the ⌘ keys of its items. */
export const hasAppMenu = () => isTauri() && !inSandbox() && /^Mac/.test(navigator.platform);
/** ⌘Enter has no item, and the menu's own ⌘Z is undo in text fields. */
const notInMenu: (keyof typeof shortcuts)[] = ['commit', 'undo'];

export function matchesShortcut(event: KeyboardEvent, action: keyof typeof shortcuts) {
  const shortcut = shortcuts[action];
  // Left unhandled here, the key reaches the menu, so the action runs once.
  if (event.metaKey && !notInMenu.includes(action) && hasAppMenu()) return false;
  return (
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    !event.altKey &&
    (event.ctrlKey || event.metaKey) &&
    event.shiftKey === ('shift' in shortcut && shortcut.shift) &&
    event.key.toLowerCase() === shortcut.key.toLowerCase()
  );
}

/** Global repository actions must not run behind a modal or context menu. */
export function shortcutsBlocked() {
  return !!document.querySelector('dialog[open], .context-menu, .app-shell[inert]');
}
