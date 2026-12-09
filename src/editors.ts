/** Editors "Open in editor" can use; `custom` runs a chosen program. */
export const EDITORS = [
  { id: 'cursor', name: 'Cursor' },
  { id: 'phpstorm', name: 'PhpStorm' },
  { id: 'vscode', name: 'Visual Studio Code' },
  { id: 'webstorm', name: 'WebStorm' },
  { id: 'windsurf', name: 'Windsurf' },
  { id: 'zed', name: 'Zed' },
  { id: 'custom', name: 'Other editor' },
] as const;

/** The editor's name for menus, e.g. "Open in Cursor". */
export function editorName(editor: string | undefined, path = '') {
  if (editor === 'custom') {
    const program = path
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.(exe|app|cmd|bat)$/i, '');
    return program || 'your editor';
  }
  return EDITORS.find((item) => item.id === editor)?.name ?? 'Visual Studio Code';
}
