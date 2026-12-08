import { useCallback, useEffect, useRef, useState } from 'react';
import { api, desktop, type DeviceLogin } from '../api';
import { errorMessage, type GitHubAccount } from '../types';
import {
  accountFromUser,
  loadAccount,
  needsSignIn,
  saveAccount,
  type GitHubUser,
} from '../account';
import { inSandbox } from '../sandbox/flag';

/** How long starting waits for GitHub before using the remembered account. */
const PATIENCE = 5000;
const RETRY = 60_000;
const OFFLINE =
  'GitHub could not be reached. You can keep working on your repositories; GitKitten will keep trying to connect.';

/** One account state shared by the home screen, settings and repository gates. */
export function useGitHubAuth(onSignedOut?: () => void) {
  const [account, setAccount] = useState<GitHubAccount | null>(null);
  const [checking, setChecking] = useState(desktop);
  const [starting, setStarting] = useState(false);
  const [login, setLogin] = useState<DeviceLogin | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);

  /** GitHub has answered whether the saved session works. */
  const [settled, setSettled] = useState(!desktop);
  const reported = useRef(false);

  const confirmed = useCallback((user: GitHubUser) => {
    const next = accountFromUser(user);
    if (!inSandbox()) saveAccount(next);
    setAccount(next);
    setError('');
    setSettled(true);
  }, []);

  // Check the saved session. Without an answer, go on with the remembered account and
  // keep asking; signing in pauses this, as it replaces the session.
  useEffect(() => {
    if (settled || starting || login) return;
    let cancelled = false;
    let asking = false;
    const carryOn = (message: string) => {
      const remembered = inSandbox() ? null : loadAccount();
      if (remembered) setAccount((current) => current ?? remembered);
      // Retries must not replace a later message, such as a failed sign-in.
      if (!reported.current) setError(remembered ? OFFLINE : message);
      reported.current = true;
      setChecking(false);
    };
    const check = async () => {
      if (asking) return;
      asking = true;
      try {
        const user = await api.github<GitHubUser>('user');
        if (cancelled) return;
        confirmed(user);
        setChecking(false);
      } catch (error) {
        if (cancelled) return;
        if (needsSignIn(error)) {
          saveAccount(null);
          setAccount(null);
          // At launch the sign-in button says enough; later, say why the repository closed.
          setError(reported.current ? errorMessage(error) : '');
          setSettled(true);
          setChecking(false);
        } else carryOn(errorMessage(error));
      } finally {
        asking = false;
      }
    };
    void check();
    const patience = setTimeout(() => {
      if (asking && !inSandbox() && loadAccount()) carryOn(OFFLINE);
    }, PATIENCE);
    const retry = setInterval(() => void check(), RETRY);
    const online = () => void check();
    window.addEventListener('online', online);
    return () => {
      cancelled = true;
      clearTimeout(patience);
      clearInterval(retry);
      window.removeEventListener('online', online);
    };
  }, [settled, starting, login, confirmed]);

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
            confirmed(user);
            setLogin(null);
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
  }, [login, confirmed]);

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
      saveAccount(null);
      setSettled(true);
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
