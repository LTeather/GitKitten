import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, Github } from 'lucide-react';
import type { GitHubAuth } from '../hooks/useGitHubAuth';
import { Spinner } from './Spinner';

/** Copies the sign-in code, then shows a tick for a moment. */
function CopyCode({ code }: { code: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const label =
    state === 'copied' ? 'Code copied' : state === 'failed' ? 'Could not copy' : 'Copy code';
  return (
    <button
      type="button"
      className="copy-code"
      aria-label={label}
      data-tooltip={label}
      onClick={() =>
        void navigator.clipboard
          .writeText(code)
          .then(() => setState('copied'))
          .catch(() => setState('failed'))
      }
    >
      {state === 'copied' ? <Check size={18} /> : <Copy size={18} />}
    </button>
  );
}

/** The signed-in row; signing out asks first, as it closes the open repository. */
function SignOut({ auth, login }: { auth: GitHubAuth; login: string }) {
  const [confirming, setConfirming] = useState(false);
  if (confirming)
    return (
      <div className="sign-out-confirm" role="group" aria-label="Confirm sign out">
        <span>Sign out of GitHub? This closes the open repository.</span>
        <div className="button-row">
          <button onClick={() => setConfirming(false)}>Cancel</button>
          <button className="danger" onClick={() => void auth.signOut()}>
            Sign out
          </button>
        </div>
      </div>
    );
  return (
    <div className="account-row">
      <span>
        <CheckCircle2 size={16} />
        Connected as {login}
      </span>
      <button onClick={() => setConfirming(true)}>Sign out</button>
    </div>
  );
}

export function GitHubConnection({ auth }: { auth: GitHubAuth }) {
  return (
    <div className="github-connection">
      {auth.error && (
        <p className="notice error" role="alert">
          {auth.error}
        </p>
      )}
      {auth.checking ? (
        <p className="session-check" role="status">
          <Spinner size={15} />
          Checking your GitHub session…
        </p>
      ) : auth.account ? (
        <SignOut auth={auth} login={auth.account.login} />
      ) : (
        <>
          {!auth.login && (
            <button className="primary" disabled={auth.busy} onClick={() => void auth.signIn()}>
              <Github size={17} />
              {auth.starting && <Spinner />}
              {auth.starting ? 'Opening GitHub…' : 'Sign in with GitHub'}
            </button>
          )}
          {auth.login && (
            <div className="device-code">
              <span>Enter this code in your browser</span>
              <div className="device-code-value">
                <strong>{auth.login.user_code}</strong>
                <CopyCode code={auth.login.user_code} />
              </div>
              <div className="button-row">
                <button className="primary" onClick={() => void auth.reopenBrowser()}>
                  Open authorization page
                </button>
                <button className="auth-cancel" onClick={auth.cancel}>
                  Cancel sign-in
                </button>
              </div>
              <small>Waiting for GitHub authorization…</small>
            </div>
          )}
          {auth.starting && !auth.login && (
            <button className="auth-cancel" onClick={auth.cancel}>
              Cancel sign-in
            </button>
          )}
        </>
      )}
    </div>
  );
}
