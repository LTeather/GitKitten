import { isSandboxAvatar } from './sandbox/flag';
import type { GitHubAccount } from './types';

export interface GitHubUser {
  login: string;
  avatar_url?: string;
  id?: number;
  name?: string | null;
}
export function accountFromUser(user: GitHubUser): GitHubAccount {
  return {
    login: user.login,
    id: user.id,
    name: user.name,
    // Enterprise Server avatars arrive as data URLs fetched by the desktop side.
    avatarUrl:
      user.avatar_url?.startsWith('https://avatars.githubusercontent.com/') ||
      isSandboxAvatar(user.avatar_url) ||
      /^data:image\/(png|jpeg|gif|webp);base64,/.test(user.avatar_url ?? '')
        ? user.avatar_url!
        : null,
  };
}

/** Whether a failed session check means signing in again, rather than GitHub being out of reach. */
export const needsSignIn = (error: unknown) =>
  ['github_signed_out', 'github_expired', 'credential_vault'].includes(
    (error as { code?: string } | null)?.code ?? '',
  );

const KEY = 'gitkitten.account';

/**
 * The public profile last confirmed by GitHub, for starting without a connection.
 * It grants nothing by itself: the session's token stays in the system's vault.
 */
export function loadAccount(): GitHubAccount | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (typeof value?.login !== 'string' || !value.login) return null;
    return accountFromUser({
      login: value.login,
      id: Number.isInteger(value.id) ? value.id : undefined,
      name: typeof value.name === 'string' ? value.name : null,
      avatar_url: typeof value.avatarUrl === 'string' ? value.avatarUrl : undefined,
    });
  } catch {
    return null;
  }
}

/** Remember the profile, or forget it with null. */
export function saveAccount(account: GitHubAccount | null) {
  try {
    if (account) localStorage.setItem(KEY, JSON.stringify(account));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, starting needs a connection to GitHub.
  }
}
