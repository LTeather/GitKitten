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

export function matchesShortcut(event: KeyboardEvent, action: keyof typeof shortcuts) {
  const shortcut = shortcuts[action];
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
