import { useCallback, useEffect, useRef, useState } from 'react';
import { api, desktop, type DeviceLogin } from '../api';
import { errorMessage, type GitHubAccount } from '../types';
import { isSandboxAvatar } from '../sandbox/flag';

interface GitHubUser {
  login: string;
  avatar_url?: string;
  id?: number;
  name?: string | null;
}
function accountFromUser(user: GitHubUser): GitHubAccount {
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

/** One account state shared by the home screen, settings and repository gates. */
export function useGitHubAuth(onSignedOut?: () => void) {
  const [account, setAccount] = useState<GitHubAccount | null>(null);
  const [checking, setChecking] = useState(desktop);
  const [starting, setStarting] = useState(false);
  const [login, setLogin] = useState<DeviceLogin | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void api
      .github<GitHubUser>('user')
      .then((user) => {
        if (!cancelled) setAccount(accountFromUser(user));
      })
      .catch((error) => {
        if (!cancelled && !['github_signed_out', 'github_expired'].includes(error?.code))
          setError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cancel = useCallback(() => {
    generation.current++;
    setStarting(false);
    setLogin(null);
    setError('');
    void api.cancelLogin().catch((error) => setError(errorMessage(error)));
  }, []);

  useEffect(() => {
    if (!login) return;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout>;
    let interval = login.interval;
    const expires = Date.now() + login.expires_in * 1000;
    const poll = async () => {
      if (cancelled) return;
      if (Date.now() >= expires) {
        setError('Sign-in code expired. Please try again.');
        setLogin(null);
        return;
      }
      try {
        const result = await api.pollLogin();
        if (cancelled) return;
        if (result.status === 'connected') {
          const user = await api.github<GitHubUser>('user');
          if (!cancelled) {
            setAccount(accountFromUser(user));
            setLogin(null);
            setError('');
          }
          return;
        }
        if (result.status === 'slow_down') interval += 5;
        timeout = setTimeout(() => void poll(), interval * 1000);
      } catch (error) {
        if (!cancelled) {
          setLogin(null);
          setError(errorMessage(error));
        }
      }
    };
    timeout = setTimeout(() => void poll(), interval * 1000);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      void api.cancelLogin().catch(() => {});
    };
  }, [login]);

  async function signIn() {
    if (checking || starting || login) return;
    const request = ++generation.current;
    setStarting(true);
    setError('');
    try {
      const next = await api.beginLogin();
      if (request !== generation.current) return;
      setLogin(next);
      await api.openUrl(next.verification_uri);
    } catch (error) {
      if (request === generation.current) setError(errorMessage(error));
    } finally {
      if (request === generation.current) setStarting(false);
    }
  }

  async function signOut() {
    try {
      await api.signOut();
      cancel();
      setAccount(null);
      onSignedOut?.();
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  return {
    account,
    checking,
    login,
    error,
    starting,
    signIn,
    signOut,
    cancel,
    busy: checking || starting || !!login,
    reopenBrowser: () =>
      login && api.openUrl(login.verification_uri).catch((error) => setError(errorMessage(error))),
  };
}

export type GitHubAuth = ReturnType<typeof useGitHubAuth>;
