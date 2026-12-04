import { CheckCircle2, Github, LoaderCircle } from 'lucide-react';
import type { GitHubAuth } from '../hooks/useGitHubAuth';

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
          <LoaderCircle className="spinning" size={15} />
          Checking your GitHub session…
        </p>
      ) : auth.account ? (
        <div className="account-row">
          <span>
            <CheckCircle2 size={16} />
            Connected as {auth.account.login}
          </span>
          <button onClick={() => void auth.signOut()}>Sign out</button>
        </div>
      ) : (
        <>
          {!auth.login && (
            <button className="primary" disabled={auth.busy} onClick={() => void auth.signIn()}>
              <Github size={17} />
              {auth.starting ? 'Opening GitHub…' : 'Sign in with GitHub'}
            </button>
          )}
          {auth.login && (
            <div className="device-code">
              <span>Enter this code in your browser</span>
              <strong>{auth.login.user_code}</strong>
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
