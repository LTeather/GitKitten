// What the command palette lists and how typing narrows it.
import type { MenuAction } from './appMenu';
import type { shortcuts } from './shortcuts';

interface PaletteAction {
  label: string;
  shortcut?: keyof typeof shortcuts;
  /** Other words people may type for it. */
  words?: string;
}

/** The menu bar's actions, which the palette offers on every platform. */
export const paletteActions: Partial<Record<MenuAction, PaletteAction>> = {
  push: { label: 'Push or publish', shortcut: 'push', words: 'upload sync' },
  pull: { label: 'Pull', shortcut: 'pull', words: 'download sync update' },
  fetch: { label: 'Fetch', words: 'sync check remote' },
  force_push: { label: 'Force push (with lease)…' },
  new_branch: { label: 'New branch…', shortcut: 'newBranch', words: 'create' },
  switch_branch: { label: 'Switch branch…', shortcut: 'branch', words: 'checkout change' },
  rename_branch: { label: 'Rename current branch…' },
  merge: { label: 'Merge into current branch…' },
  cleanup_branches: { label: 'Clean up branches…', words: 'delete merged stale prune old' },
  recover_commits: {
    label: 'Recover lost commits…',
    words: 'reflog restore undo reset deleted branch orphan dangling',
  },
  stash: { label: 'Stash all changes…', words: 'shelve save' },
  create_pull: { label: 'Create pull request…', words: 'pr open new' },
  undo: { label: 'Undo last operation…', shortcut: 'undo', words: 'revert back' },
  changes: { label: 'Show changes', shortcut: 'changes', words: 'working files commit' },
  history: { label: 'Show history', shortcut: 'history', words: 'graph commits log' },
  branches: {
    label: 'Show repository',
    shortcut: 'branches',
    words: 'branches tags stashes remotes',
  },
  pulls: { label: 'Show pull requests', shortcut: 'pulls', words: 'pr github' },
  issues: { label: 'Show issues', shortcut: 'issues', words: 'github' },
  actions: { label: 'Show workflow runs', shortcut: 'actions', words: 'github actions ci' },
  releases: { label: 'Show releases', shortcut: 'releases', words: 'github tag version notes' },
  security: {
    label: 'Show security alerts',
    words: 'github dependabot code scanning vulnerabilities codeql',
  },
  insights: {
    label: 'Repository insights…',
    words: 'activity contributors statistics stats chart authors commits',
  },
  back: { label: 'Back', shortcut: 'back', words: 'previous commit file last' },
  forward: { label: 'Forward', shortcut: 'forward', words: 'next commit file' },
  find: { label: 'Find in diff or history', shortcut: 'find', words: 'search' },
  refresh: { label: 'Refresh', shortcut: 'refresh', words: 'reload' },
  previous_repository: {
    label: 'Switch to previous repository',
    shortcut: 'previousRepository',
    words: 'last recent toggle tab',
  },
  zoom_in: { label: 'Zoom in', shortcut: 'zoomIn', words: 'bigger larger text size scale' },
  zoom_out: { label: 'Zoom out', shortcut: 'zoomOut', words: 'smaller text size scale' },
  zoom_reset: { label: 'Actual size', shortcut: 'zoomReset', words: 'zoom reset 100' },
  open: { label: 'Open repository…', shortcut: 'open', words: 'add local folder' },
  clone: { label: 'Clone repository…', words: 'download' },
  new_repository: { label: 'New repository…', words: 'create init' },
  remotes: { label: 'Manage remotes…', words: 'origin url' },
  terminal: { label: 'Open in terminal', words: 'shell command line' },
  reveal: { label: 'Show in file manager', words: 'explorer finder folder' },
  editor: { label: 'Open in external editor', words: 'code vscode cursor' },
  view_github: { label: 'View on GitHub', words: 'browser web' },
  activity: { label: 'Activity log', words: 'operations output' },
  settings: { label: 'Settings…', words: 'preferences options theme appearance' },
  help: { label: 'Keyboard shortcuts', shortcut: 'help', words: 'keys' },
  check_updates: { label: 'Check for updates…', words: 'version upgrade' },
  website: { label: 'GitKitten on GitHub' },
  report_issue: { label: 'Report an issue…', words: 'bug feedback' },
};

export interface PaletteItem {
  id: string;
  kind: 'action' | 'branch' | 'repository';
  label: string;
  /** Shown beside the label, such as a repository's folder. */
  detail?: string;
  words?: string;
  shortcut?: keyof typeof shortcuts;
  run: () => unknown;
}

const startsWord = (text: string, at: number) => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]);

/** Whether each letter starts a word or follows the letter before it ("nb" for "new branch"). */
function initials(query: string, text: string): boolean {
  // Where each matched letter could be, so far; -1 stands before the text.
  let ends = new Set([-1]);
  for (const letter of query) {
    const first = Math.min(...ends);
    const next = new Set<number>();
    for (let at = text.indexOf(letter, first + 1); at >= 0; at = text.indexOf(letter, at + 1))
      if (startsWord(text, at) || ends.has(at - 1)) next.add(at);
    if (!next.size) return false;
    ends = next;
  }
  return true;
}

function score(word: string, text: string): number {
  let best = 0;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    best = Math.max(best, (at === 0 ? 100 : startsWord(text, at) ? 80 : 40) - at / 1000);
  return best || (word.length > 1 && initials(word, text) ? 20 : 0);
}

/** Items matching every typed word, best first; all of them, in order, for an empty query. */
export function searchPalette(items: PaletteItem[], query: string, limit = 60): PaletteItem[] {
  // A bounded query keeps the initials search cheap whatever is pasted.
  const words = query.slice(0, 60).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items.slice(0, limit);
  return items
    .map((item) => {
      const label = item.label.toLowerCase();
      const extra = `${item.words ?? ''} ${item.detail ?? ''}`.toLowerCase();
      const scores = words.map((word) => Math.max(score(word, label), score(word, extra) / 4));
      return {
        item,
        score: scores.every(Boolean) ? scores.reduce((sum, value) => sum + value, 0) : 0,
      };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((match) => match.item);
}
