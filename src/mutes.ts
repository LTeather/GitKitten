// Workflows whose finished runs are not announced, remembered on this device.
import { useSyncExternalStore } from 'react';

export interface MutedWorkflow {
  /** `owner/name`. */
  repo: string;
  /** The workflow's name, as its runs report it. */
  workflow: string;
}

const KEY = 'gitkitten.muted-workflows';
const LIMIT = 200;
const listeners = new Set<() => void>();
let muted: MutedWorkflow[] | null = null;

/** Stored mutes, ignoring anything malformed. */
export function parseMutes(text: string | null): MutedWorkflow[] {
  try {
    const value: unknown = JSON.parse(text || '[]');
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => typeof item?.repo === 'string' && typeof item.workflow === 'string')
      .map(({ repo, workflow }) => ({ repo, workflow }))
      .slice(-LIMIT);
  } catch {
    return [];
  }
}

/** GitHub ignores case in repository names, and clones may spell them differently. */
const same = (a: MutedWorkflow, b: MutedWorkflow) =>
  a.workflow === b.workflow && a.repo.toLowerCase() === b.repo.toLowerCase();

export const isMuted = (list: MutedWorkflow[], item: MutedWorkflow) =>
  list.some((other) => same(other, item));

export const toggledMute = (list: MutedWorkflow[], item: MutedWorkflow) =>
  isMuted(list, item) ? list.filter((other) => !same(other, item)) : [...list, item].slice(-LIMIT);

export function mutedWorkflows(): MutedWorkflow[] {
  if (!muted) {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(KEY);
    } catch {
      // Without storage, mutes last for this session.
    }
    muted = parseMutes(stored);
  }
  return muted;
}

export function toggleMute(item: MutedWorkflow) {
  muted = toggledMute(mutedWorkflows(), item);
  try {
    localStorage.setItem(KEY, JSON.stringify(muted));
  } catch {
    // Still muted until the app closes.
  }
  listeners.forEach((listener) => listener());
}

export function useMutedWorkflows(): MutedWorkflow[] {
  return useSyncExternalStore((changed) => {
    listeners.add(changed);
    return () => listeners.delete(changed);
  }, mutedWorkflows);
}
