import { expect, it } from 'vitest';
import { editorName } from './editors';

it('names the chosen editor for menus', () => {
  expect(editorName(undefined)).toBe('Visual Studio Code');
  expect(editorName('cursor')).toBe('Cursor');
  expect(editorName('custom', String.raw`C:\Program Files\Sublime Text\sublime_text.exe`)).toBe(
    'sublime_text',
  );
  expect(editorName('custom', '/Applications/Zed.app')).toBe('Zed');
  expect(editorName('custom')).toBe('your editor');
});
