import { isTauri } from '@tauri-apps/api/core';
import { inSandbox } from './sandbox/flag';

interface Shortcut {
  key: string;
  shift?: boolean;
  /** Pressed with Alt instead of Ctrl or ⌘. */
  alt?: boolean;
  label: string;
  keys: string;
}

export const shortcuts = {
  open: { key: 'o', label: 'Open repository', keys: 'O' },
  refresh: { key: 'r', label: 'Refresh repository', keys: 'R' },
  find: { key: 'f', label: 'Find in diff or history', keys: 'F' },
  palette: { key: 'k', label: 'Command palette', keys: 'K' },
  commit: { key: 'Enter', label: 'Submit commit or dialog form', keys: 'Enter' },
  branch: { key: 'b', label: 'Switch branch', keys: 'B' },
  newBranch: { key: 'n', shift: true, label: 'New branch', keys: 'Shift+N' },
  push: { key: 'p', label: 'Push / publish branch', keys: 'P' },
  pull: { key: 'p', shift: true, label: 'Pull', keys: 'Shift+P' },
  undo: { key: 'z', label: 'Undo last operation', keys: 'Z' },
  changes: { key: '1', label: 'Show changes', keys: '1' },
  history: { key: '2', label: 'Show history', keys: '2' },
  branches: { key: '3', label: 'Show repository', keys: '3' },
  pulls: { key: '4', label: 'Show pull requests', keys: '4' },
  issues: { key: '5', label: 'Show issues', keys: '5' },
  actions: { key: '6', label: 'Show workflow runs', keys: '6' },
  releases: { key: '7', label: 'Show releases', keys: '7' },
  nextChange: { key: 'ArrowDown', alt: true, label: 'Next change', keys: '↓' },
  previousChange: { key: 'ArrowUp', alt: true, label: 'Previous change', keys: '↑' },
  nextFile: { key: 'ArrowDown', alt: true, shift: true, label: 'Next file', keys: 'Shift+↓' },
  previousFile: {
    key: 'ArrowUp',
    alt: true,
    shift: true,
    label: 'Previous file',
    keys: 'Shift+↑',
  },
  back: { key: 'ArrowLeft', alt: true, label: 'Back to the last commit or file', keys: '←' },
  forward: { key: 'ArrowRight', alt: true, label: 'Forward again', keys: '→' },
  help: { key: '/', label: 'Keyboard shortcuts', keys: '/' },
} as const satisfies Record<string, Shortcut>;

/** The keys of a shortcut as this system names them, such as Ctrl, Shift, P. */
export function shortcutKeys(action: keyof typeof shortcuts): string[] {
  const shortcut: Shortcut = shortcuts[action];
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const modifier = shortcut.alt ? (mac ? '⌥' : 'Alt') : mac ? '⌘' : 'Ctrl';
  return [modifier, ...shortcut.keys.split('+')];
}

/** On macOS the desktop app has a menu bar, which handles the ⌘ keys of its items. */
export const hasAppMenu = () => isTauri() && !inSandbox() && /^Mac/.test(navigator.platform);
/** ⌘Enter has no item, and the menu's own ⌘Z is undo in text fields. */
const notInMenu: (keyof typeof shortcuts)[] = ['commit', 'undo'];

export function matchesShortcut(event: KeyboardEvent, action: keyof typeof shortcuts) {
  const shortcut: Shortcut = shortcuts[action];
  // Left unhandled here, the key reaches the menu, so the action runs once.
  if (event.metaKey && !notInMenu.includes(action) && hasAppMenu()) return false;
  return (
    !event.defaultPrevented &&
    !event.repeat &&
    !event.isComposing &&
    event.altKey === !!shortcut.alt &&
    (event.ctrlKey || event.metaKey) === !shortcut.alt &&
    event.shiftKey === !!shortcut.shift &&
    (event.key.toLowerCase() === shortcut.key.toLowerCase() ||
      // Some layouts type digits with Shift.
      (/^\d$/.test(shortcut.key) && event.code === `Digit${shortcut.key}`))
  );
}

/** Whether a key press belongs to a text field, which has its own use for it. */
export function isTyping({ target }: Event) {
  return (
    (target instanceof HTMLInputElement && !['checkbox', 'radio'].includes(target.type)) ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/** Global repository actions must not run behind a modal or context menu. */
export function shortcutsBlocked() {
  return !!document.querySelector('dialog[open], .context-menu, .app-shell[inert]');
}
