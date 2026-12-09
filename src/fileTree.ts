/** Changed files shown as a list of paths or as a tree of folders, chosen on this device. */

export type ChangesLayout = 'list' | 'tree';

const KEY = 'gitkitten.changes-layout';

export function storedLayout(): ChangesLayout {
  try {
    return localStorage.getItem(KEY) === 'tree' ? 'tree' : 'list';
  } catch {
    return 'list';
  }
}

export function storeLayout(layout: ChangesLayout) {
  try {
    localStorage.setItem(KEY, layout);
  } catch {
    // Without storage, the layout lasts until the app closes.
  }
}

export interface FolderRow<T> {
  kind: 'folder';
  /** The folder's full path, which identifies it; `name` may join several folders. */
  path: string;
  name: string;
  depth: number;
  /** The folder row around this one, or null at the repository root. */
  parent: string | null;
  open: boolean;
  /** Every file under the folder, at any depth, in the order the tree shows them. */
  files: T[];
}
export interface FileRow<T> {
  kind: 'file';
  file: T;
  name: string;
  depth: number;
  /** The folder row this file sits in, or null at the repository root. */
  parent: string | null;
}
export type TreeRow<T> = FolderRow<T> | FileRow<T>;

interface Folder<T> {
  name: string;
  path: string;
  folders: Map<string, Folder<T>>;
  files: { name: string; file: T }[];
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/**
 * Rows of a folder tree: folders first, then files, each in name order. A folder
 * whose only content is one other folder shares its row, as `docs/legacy`. Files
 * in closed folders are left out, but their folders still count them.
 */
export function treeRows<T extends { path: string }>(
  files: readonly T[],
  closed: ReadonlySet<string> = new Set(),
): TreeRow<T>[] {
  const root: Folder<T> = { name: '', path: '', folders: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let folder = root;
    for (let i = 0; i < parts.length - 1; i++) {
      let next = folder.folders.get(parts[i]);
      if (!next) {
        next = {
          name: parts[i],
          path: parts.slice(0, i + 1).join('/'),
          folders: new Map(),
          files: [],
        };
        folder.folders.set(parts[i], next);
      }
      folder = next;
    }
    folder.files.push({ name: parts[parts.length - 1], file });
  }
  const rows: TreeRow<T>[] = [];
  const walk = (folder: Folder<T>, depth: number, parent: string | null): T[] => {
    const under: T[] = [];
    for (let child of [...folder.folders.values()].sort(byName)) {
      let name = child.name;
      while (child.folders.size === 1 && !child.files.length) {
        child = [...child.folders.values()][0];
        name += `/${child.name}`;
      }
      const open = !closed.has(child.path);
      const row: FolderRow<T> = {
        kind: 'folder',
        path: child.path,
        name,
        depth,
        parent,
        open,
        files: [],
      };
      rows.push(row);
      const start = rows.length;
      row.files = walk(child, depth + 1, child.path);
      if (!open) rows.splice(start);
      under.push(...row.files);
    }
    for (const { name, file } of [...folder.files].sort(byName)) {
      rows.push({ kind: 'file', file, name, depth, parent });
      under.push(file);
    }
    return under;
  };
  walk(root, 0, null);
  return rows;
}
