import { invoke, isTauri } from '@tauri-apps/api/core';
import type {
  Commit,
  CommitDetails,
  ConflictFile,
  Diff,
  Environment,
  Mutation,
  Settings,
  Snapshot,
  StashDetails,
} from './types';
import type { GitHubRemote, PullAction } from './github';

export const desktop = isTauri();

// Keep the IPC surface in one place: components never construct Git commands.
export const api = {
  environment: () => invoke<Environment>('environment'),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  repository: (path: string) => invoke<Snapshot>('repository', { path }),
  history: (path: string, limit: number, reference?: string) =>
    invoke<Commit[]>('history', { path, limit, reference: reference || null }),
  stashDetails: (path: string, name: string) =>
    invoke<StashDetails>('stash_details', { path, name }),
  details: (path: string, oid: string) => invoke<CommitDetails>('commit_details', { path, oid }),
  diff: (path: string, file: string, source: string, oid?: string) =>
    invoke<Diff>('file_diff', { path, file, source, oid: oid || null }),
  conflictFile: (path: string, file: string) =>
    invoke<ConflictFile>('conflict_file', { path, file }),
  mutate: (path: string, request: Mutation) => invoke<string>('mutate', { path, request }),
  watch: (path: string) => invoke<void>('watch_repository', { path }),
  create: (destination: string, remote?: string) =>
    invoke<string>('create_repository', { destination, remote: remote || null }),
  github: <T>(resource: string, page = 1, owner?: string, repo?: string, number?: number) =>
    invoke<T>('github_get', {
      resource,
      page,
      owner: owner || null,
      repo: repo || null,
      number: number ?? null,
    }),
  githubPull: <T>(owner: string, repo: string, request: PullAction) =>
    invoke<T>('github_pull', { owner, repo, request }),
  githubRemote: (path: string) => invoke<GitHubRemote | null>('github_remote', { path }),
  beginLogin: () => invoke<DeviceLogin>('github_begin'),
  pollLogin: () => invoke<{ status: string }>('github_poll'),
  cancelLogin: () => invoke<void>('github_cancel'),
  signOut: () => invoke<void>('github_sign_out'),
  checkoutPr: (path: string, remote: string, number: number) =>
    invoke<void>('checkout_pr', { path, remote, number }),
  commitAvatar: (owner: string, repo: string, oid: string) =>
    invoke<string | null>('commit_avatar', { owner, repo, oid }),
  fileAction: (path: string, file: string, action: 'reveal' | 'editor' | 'open') =>
    invoke<void>('file_action', { path, file, action }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  credentialAnswer: (id: string, value: string | null) =>
    invoke<void>('credential_answer', { id, value }),
};

export interface DeviceLogin {
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}
