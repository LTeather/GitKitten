// Repositories and branches kept at the top of their lists, remembered on this device.
import { useSyncExternalStore } from 'react';

interface Pins {
  /** Repository folders, in the order they are shown. */
  repositories: string[];
  /** Full ref names by repository folder. */
  branches: Record<string, string[]>;
}

const KEY = 'gitkitten.pins';
const LIMIT = 50;
const listeners = new Set<() => void>();
let pins: Pins | null = null;

const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').slice(0, LIMIT)
    : [];

/** Stored pins, ignoring anything malformed. */
export function parsePins(text: string | null): Pins {
  try {
    const value = JSON.parse(text || '{}');
    const branches = value?.branches;
    return {
      repositories: strings(value?.repositories),
      branches:
        branches && typeof branches === 'object' && !Array.isArray(branches)
          ? Object.fromEntries(
              Object.entries(branches)
                .map(([root, names]) => [root, strings(names)] as const)
                .filter(([, names]) => names.length),
            )
          : {},
    };
  } catch {
    return { repositories: [], branches: {} };
  }
}

function read(): Pins {
  if (!pins) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      // Without storage, pins last for this session.
    }
    pins = parsePins(stored);
  }
  return pins;
}

function write(next: Pins) {
  pins = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Pins are a convenience; ignore unavailable storage.
  }
  listeners.forEach((listener) => listener());
}

export const toggled = (list: string[], item: string) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item].slice(-LIMIT);

export function toggleRepositoryPin(path: string) {
  write({ ...read(), repositories: toggled(read().repositories, path) });
}
export function toggleBranchPin(root: string, name: string) {
  const { [root]: names = [], ...others } = read().branches;
  const next = toggled(names, name);
  write({ ...read(), branches: next.length ? { ...others, [root]: next } : others });
}

/** `list` with `item` in the place of `target`, which makes room. */
export function moved(list: string[], item: string, target: string) {
  const to = list.indexOf(target);
  if (to < 0 || !list.includes(item)) return list;
  const next = list.filter((other) => other !== item);
  next.splice(to, 0, item);
  return next;
}

export function moveRepositoryPin(path: string, target: string) {
  write({ ...read(), repositories: moved(read().repositories, path, target) });
}
export function moveBranchPin(root: string, name: string, target: string) {
  const { branches } = read();
  if (branches[root])
    write({ ...read(), branches: { ...branches, [root]: moved(branches[root], name, target) } });
}

/** Keep a moved repository's pins. */
export function movePins(from: string, to: string) {
  const { repositories, branches } = read();
  const { [from]: names, ...others } = branches;
  write({
    repositories: [...new Set(repositories.map((path) => (path === from ? to : path)))],
    branches: names ? { [to]: names, ...others } : branches,
  });
}

export function usePins(): Pins {
  return useSyncExternalStore((changed) => {
    listeners.add(changed);
    return () => listeners.delete(changed);
  }, read);
}

/** `items` with the pinned ones first, in the order of `pinned`. */
export function pinnedFirst<T>(items: T[], pinned: string[], name: (item: T) => string): T[] {
  const first = pinned.flatMap((pin) => items.filter((item) => name(item) === pin));
  return [...first, ...items.filter((item) => !pinned.includes(name(item)))];
}
