import { expect, it } from 'vitest';
import { byPath } from './api';

it('orders files like GitHub Desktop: by full path, case-sensitively', () => {
  const paths = [
    'src/styles.css',
    'src/api.ts',
    'README.md',
    'src-tauri/src/lib.rs',
    'src/App.tsx',
    'src/components/CommitGraph.tsx',
    '.github/workflows/build.yml',
  ];
  expect(
    paths
      .map((path) => ({ path }))
      .sort(byPath)
      .map((file) => file.path),
  ).toEqual([
    '.github/workflows/build.yml',
    'README.md',
    'src-tauri/src/lib.rs',
    'src/App.tsx',
    'src/api.ts',
    'src/components/CommitGraph.tsx',
    'src/styles.css',
  ]);
});
