/** What was on screen in a repository, restored when it is opened again. */
export interface RepositoryView {
  /** History filter (a full ref name), or '' for all history. */
  reference: string;
  panel: 'changes' | 'github';
  commit: string | null;
  pullRequest: number | null;
}

const KEY = 'gitkitten.views';
const LIMIT = 20;

function readAll(): Record<string, RepositoryView> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function loadView(root: string): RepositoryView | null {
  const view = readAll()[root];
  if (!view || typeof view !== 'object') return null;
  return {
    reference: typeof view.reference === 'string' ? view.reference : '',
    panel: view.panel === 'github' ? 'github' : 'changes',
    commit: typeof view.commit === 'string' ? view.commit : null,
    pullRequest: Number.isInteger(view.pullRequest) ? view.pullRequest : null,
  };
}

export function saveView(root: string, view: RepositoryView) {
  // Most recently saved first, so the oldest repositories drop off.
  const others = Object.entries(readAll()).filter(([path]) => path !== root);
  const next = Object.fromEntries([[root, view], ...others].slice(0, LIMIT));
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Restoring the view is a convenience; ignore unavailable storage.
  }
}
