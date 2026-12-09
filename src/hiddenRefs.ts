// Branches, remote branches and tags left out of the graph, remembered on this device
// for each repository. They are a view preference: refs themselves never change.
import { useSyncExternalStore } from 'react';

const KEY = 'gitkitten.hidden-refs';
/** The backend refuses more, which keeps Git's command line short. */
export const HIDDEN_LIMIT = 200;
const REPOSITORY_LIMIT = 50;
const NONE: string[] = [];
const listeners = new Set<() => void>();
let hidden: Record<string, string[]> | null = null;

/** A full branch, remote branch or tag name, or `refs/remotes/<remote>/*`. */
export const validHidden = (name: string) =>
  /^refs\/(heads|remotes|tags)\/[^\s*?[\\]/.test(name) &&
  !name.includes('..') &&
  (!name.includes('*') || /^refs\/remotes\/[^/*]+\/\*$/.test(name));

/** Stored hidden references by repository, ignoring anything malformed. */
export function parseHidden(text: string | null): Record<string, string[]> {
  try {
    const value: unknown = JSON.parse(text || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value)
        .slice(-REPOSITORY_LIMIT)
        .map(([root, names]) => [
          root,
          Array.isArray(names)
            ? [...new Set(names.filter((name): name is string => typeof name === 'string'))]
                .filter(validHidden)
                .slice(0, HIDDEN_LIMIT)
            : [],
        ])
        .filter(([, names]) => names.length),
    );
  } catch {
    return {};
  }
}

function read() {
  if (!hidden) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      // Without storage, hidden branches last for this session.
    }
    hidden = parseHidden(stored);
  }
  return hidden;
}

function write(root: string, names: string[]) {
  const others = Object.fromEntries(Object.entries(read()).filter(([key]) => key !== root));
  hidden = names.length ? { ...others, [root]: names.slice(0, HIDDEN_LIMIT) } : others;
  try {
    localStorage.setItem(KEY, JSON.stringify(hidden));
  } catch {
    // A convenience; ignore unavailable storage.
  }
  listeners.forEach((listener) => listener());
}

export const hiddenRefs = (root: string) => read()[root] ?? NONE;

export function toggleHidden(root: string, name: string) {
  if (!validHidden(name)) return;
  const names = hiddenRefs(root);
  write(root, names.includes(name) ? names.filter((item) => item !== name) : [...names, name]);
}
/** Hide every branch of a remote; its single hidden branches are then covered. */
export function hideRemote(root: string, remote: string) {
  const all = `refs/remotes/${remote}/*`;
  if (!validHidden(all)) return;
  const prefix = `refs/remotes/${remote}/`;
  write(root, [...hiddenRefs(root).filter((name) => !name.startsWith(prefix)), all]);
}
export const showAll = (root: string) => write(root, []);

/** Whether `ref` is left out of the graph by the hidden names. */
export const isHidden = (names: string[], ref: string) =>
  names.some((name) => (name.endsWith('/*') ? ref.startsWith(name.slice(0, -1)) : name === ref));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useHiddenRefs(root: string) {
  return useSyncExternalStore(subscribe, () => (root ? hiddenRefs(root) : NONE));
}
