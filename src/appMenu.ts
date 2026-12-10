// The macOS menu bar, built in `src-tauri/src/app_menu.rs`.
import { useEffect, useRef } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { api } from './api';
import { hasAppMenu, shortcutsBlocked } from './shortcuts';

export const menuActions = [
  'check_updates',
  'settings',
  'new_repository',
  'open',
  'clone',
  'find',
  'palette',
  'back',
  'forward',
  'changes',
  'history',
  'branches',
  'pulls',
  'issues',
  'actions',
  'releases',
  'security',
  'activity',
  'refresh',
  'previous_repository',
  'zoom_in',
  'zoom_out',
  'zoom_reset',
  'push',
  'pull',
  'fetch',
  'force_push',
  'view_github',
  'terminal',
  'reveal',
  'editor',
  'undo',
  'remotes',
  'new_branch',
  'switch_branch',
  'rename_branch',
  'stash',
  'merge',
  'cleanup_branches',
  'recover_commits',
  'insights',
  'create_pull',
  'help',
  'website',
  'report_issue',
] as const;
export type MenuAction = (typeof menuActions)[number];

/** What each action does now; anything but a function leaves its item disabled. */
export type MenuHandlers = Partial<Record<MenuAction, (() => unknown) | false | null>>;

const sources = new Set<{ current: MenuHandlers }>();
let reported = '';
let scheduled = false;

function handler(action: MenuAction) {
  // What was shown last goes first: an open diff answers Find before the history does.
  for (const source of [...sources].reverse()) {
    const run = source.current[action];
    if (run) return run;
  }
}

/** The actions that can run now, for the command palette. */
export const availableActions = () => menuActions.filter(handler);
export const runAction = (action: MenuAction) => handler(action)?.();

/** Tell the menu bar which items to enable, once per batch of renders. */
function report() {
  if (scheduled || !hasAppMenu()) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    const available = availableActions();
    const next = available.join();
    if (next === reported) return;
    reported = next;
    void api.setMenuActions(available).catch(() => {
      reported = '';
    });
  });
}

/** Provide menu bar actions while the component is shown. */
export function useMenuActions(handlers: MenuHandlers) {
  const current = useRef(handlers);
  useEffect(() => {
    sources.add(current);
    return () => {
      sources.delete(current);
      report();
    };
  }, []);
  useEffect(() => {
    current.current = handlers;
    report();
  });
}

/** Run chosen menu items. Like shortcuts, they wait for open dialogs. */
export function useMenuEvents() {
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen<MenuAction>('menu-action', ({ payload }) => {
      if (!shortcutsBlocked()) runAction(payload);
    });
    return () => void unlisten.then((stop) => stop());
  }, []);
}
