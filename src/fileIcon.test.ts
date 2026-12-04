import fs from 'node:fs';
import { expect, it } from 'vitest';
import { fileIconId as lookup, fileTypeLabel } from './components/FileIcon';
import icons from './generated/file-icons.json';

const fileIconId = (path: string) => lookup(icons, path);

it('matches files like the Material Icon Theme in VS Code', () => {
  expect(fileIconId('src/App.tsx')).toBe('react_ts');
  expect(fileIconId('src/api.ts')).toBe('typescript');
  expect(fileIconId('src/graph.test.ts')).toBe('test-ts');
  expect(fileIconId('vite.config.ts')).toBe('vite');
  expect(fileIconId('package.json')).toBe('nodejs');
  expect(fileIconId('README.md')).toBe('readme');
  expect(fileIconId('docs/development.md')).toBe('markdown');
  expect(fileIconId('src\\styles.css')).toBe('css');
  expect(fileIconId('src-tauri/src/git.rs')).toBe('rust');
  expect(fileIconId('src-tauri/Cargo.lock')).toBe('lock');
  expect(fileIconId('.gitignore')).toBe('git');
  expect(fileIconId('public/brand/Logo.PNG')).toBe('image');
  expect(fileIconId('notes.unknown-extension')).toBe('file');
  expect(fileIconId('Makefile')).not.toBe('');
});

it('ships every icon the mapping can return', () => {
  const ids = new Set([
    icons.file,
    ...Object.values(icons.fileNames),
    ...Object.values(icons.fileExtensions),
  ]);
  const missing = [...ids].filter((id) => !fs.existsSync(`public/file-icons/${id}.svg`));
  expect(missing).toEqual([]);
  expect(fs.existsSync('public/file-icons/LICENSE')).toBe(true);
});

it('names file types for icon tooltips', () => {
  expect(fileTypeLabel('react_ts')).toBe('React TypeScript file');
  expect(fileTypeLabel('readme')).toBe('Readme file');
  expect(fileTypeLabel('svg')).toBe('SVG image');
  expect(fileTypeLabel('file')).toBe('File');
  expect(fileTypeLabel('some-new_type')).toBe('Some New Type file');
});
