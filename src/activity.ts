import { useSyncExternalStore } from 'react';
import { inSandbox } from './sandbox/flag';

export interface Activity {
  id: string;
  at: string;
  path: string;
  action: string;
  state: 'running' | 'success' | 'failure';
  message: string;
}
const key = 'gitkitten.activity';
const listeners = new Set<() => void>();
// Git output can contain credentials, remote URLs and hook output. Keep only
// operation metadata on disk; detailed output is available for this session.
let entries: Activity[] = [];
let loaded = false;
function read() {
  if (!loaded) {
    loaded = true;
    try {
      const saved: unknown = inSandbox() ? [] : JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(saved))
        entries = saved
          .filter(
            (v): v is Activity =>
              v &&
              typeof v.id === 'string' &&
              typeof v.at === 'string' &&
              typeof v.path === 'string' &&
              typeof v.action === 'string' &&
              v.action.replaceAll('_', ' ').toLowerCase() !== 'background fetch' &&
              ['success', 'failure', 'running'].includes(v.state),
          )
          .slice(0, 200)
          .map((v) => ({
            ...v,
            state: v.state === 'running' ? 'failure' : v.state,
            message: v.state === 'running' ? 'App closed before the result was recorded.' : '',
          }));
    } catch {
      entries = [];
    }
  }
  return entries;
}
function publish(next: Activity[]) {
  entries = next.slice(0, 200);
  if (!inSandbox()) {
    try {
      localStorage.setItem(key, JSON.stringify(entries.map((v) => ({ ...v, message: '' }))));
    } catch {
      /* Storage may be unavailable. */
    }
  }
  listeners.forEach((listener) => listener());
}
export async function recordActivity<T>(
  path: string,
  action: string,
  task: () => Promise<T>,
): Promise<T> {
  const entry: Activity = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    path,
    action: action.replaceAll('_', ' '),
    state: 'running',
    message: '',
  };
  publish([entry, ...read()]);
  const finish = (state: Activity['state'], message: string) =>
    publish(read().map((v) => (v.id === entry.id ? { ...v, state, message } : v)));
  try {
    const result = await task();
    finish('success', typeof result === 'string' ? result.slice(0, 12000) : '');
    return result;
  } catch (error) {
    finish(
      'failure',
      String(
        typeof error === 'object' && error && 'message' in error ? error.message : error,
      ).slice(0, 12000),
    );
    throw error;
  }
}
export function clearActivity() {
  publish([]);
}
export function useActivity() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, read);
}
