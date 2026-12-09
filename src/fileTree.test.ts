import { describe, expect, it } from 'vitest';
import { treeRows, type TreeRow } from './fileTree';

const files = [
  'src/hooks/useGates.ts',
  'README.md',
  'src/components/FlightBoard.tsx',
  'docs/legacy/old-notes.md',
  'src/App.tsx',
  'src/components/Arrivals.tsx',
].map((path) => ({ path }));

const outline = (rows: TreeRow<{ path: string }>[]) =>
  rows.map(
    (row) => `${'  '.repeat(row.depth)}${row.kind === 'folder' ? `${row.name}/` : row.name}`,
  );

describe('treeRows', () => {
  it('lists folders before files, each in name order, and merges single-folder chains', () => {
    expect(outline(treeRows(files))).toEqual([
      'docs/legacy/',
      '  old-notes.md',
      'src/',
      '  components/',
      '    Arrivals.tsx',
      '    FlightBoard.tsx',
      '  hooks/',
      '    useGates.ts',
      '  App.tsx',
      'README.md',
    ]);
  });

  it('identifies a merged folder by its deepest path and counts every file under a folder', () => {
    const rows = treeRows(files);
    const legacy = rows[0];
    expect(legacy).toMatchObject({ kind: 'folder', path: 'docs/legacy', name: 'docs/legacy' });
    const src = rows.find((row) => row.kind === 'folder' && row.path === 'src');
    expect(src?.kind === 'folder' && src.files.map((file) => file.path)).toEqual([
      'src/components/Arrivals.tsx',
      'src/components/FlightBoard.tsx',
      'src/hooks/useGates.ts',
      'src/App.tsx',
    ]);
    const file = rows.find((row) => row.kind === 'file' && row.name === 'useGates.ts');
    expect(file).toMatchObject({ parent: 'src/hooks', depth: 2 });
  });

  it('hides the contents of closed folders but keeps their files counted', () => {
    const rows = treeRows(files, new Set(['src/components', 'docs/legacy']));
    expect(outline(rows)).toEqual([
      'docs/legacy/',
      'src/',
      '  components/',
      '  hooks/',
      '    useGates.ts',
      '  App.tsx',
      'README.md',
    ]);
    const components = rows.find((row) => row.kind === 'folder' && row.path === 'src/components');
    expect(components).toMatchObject({ open: false });
    expect(components?.kind === 'folder' && components.files).toHaveLength(2);
  });

  it('keeps files at the root and folders with the same name as a file apart', () => {
    expect(outline(treeRows([{ path: 'a' }, { path: 'a.d/b' }, { path: 'b/c' }]))).toEqual([
      'a.d/',
      '  b',
      'b/',
      '  c',
      'a',
    ]);
  });
});
