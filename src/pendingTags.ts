// Tags created in the app wait to go out with the next push, like GitHub
// Desktop. Remembered per repository; tags deleted since drop out.
import type { Snapshot } from './types';

const key = (root: string) => `gitkitten.tagsToPush.${root}`;

function read(root: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(root)) ?? '[]');
    return Array.isArray(value) ? value.filter((tag) => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}
function write(root: string, tags: string[]) {
  try {
    if (tags.length) localStorage.setItem(key(root), JSON.stringify(tags));
    else localStorage.removeItem(key(root));
  } catch {
    // Remembering is a convenience; the tags can still be pushed from their menu.
  }
}

/** Tags waiting to be pushed that still exist locally. */
export function pendingTags(snapshot: Pick<Snapshot, 'root' | 'references'>): string[] {
  const existing = new Set(
    snapshot.references
      .filter((ref) => ref.name.startsWith('refs/tags/'))
      .map((ref) => ref.name.slice('refs/tags/'.length)),
  );
  return read(snapshot.root).filter((tag) => existing.has(tag));
}
export function addPendingTag(root: string, tag: string) {
  const tags = read(root);
  if (!tags.includes(tag)) write(root, [...tags, tag]);
}
export function removePendingTags(root: string, done: string[]) {
  write(
    root,
    read(root).filter((tag) => !done.includes(tag)),
  );
}
