import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { api } from '../api';
import { noreplyEmail } from '../github';
import { errorMessage, type GitHubAccount, type Identity } from '../types';
import { SettingsSection } from './SettingsSection';

/** The name and email on new commits, in the global Git configuration. */
export function GitIdentity({
  account,
  host,
  onError,
}: {
  account: GitHubAccount | null;
  host: string;
  onError: (message: string) => void;
}) {
  const [saved, setSaved] = useState<Identity | null>(null);
  const [identity, setIdentity] = useState<Identity>({ name: '', email: '' });
  // Opens by itself when Git has no name or email, as commits fail without them.
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    void api
      .identity()
      .then((value) => {
        setSaved(value);
        setIdentity(value);
        setMissing(!value.name || !value.email);
      })
      .catch((error) => onError(errorMessage(error)));
  }, [onError]);
  const next = { name: identity.name.trim(), email: identity.email.trim() };
  const changed = !!saved && (saved.name !== next.name || saved.email !== next.email);
  const email = account && noreplyEmail(account, host);
  return (
    <SettingsSection
      key={String(missing)}
      title="Git identity"
      icon={<UserRound size={17} aria-hidden="true" />}
      open={missing}
    >
      <p>
        The name and email on your commits, here and in a terminal. This sets Git&apos;s global
        configuration; a repository with its own settings keeps them.
      </p>
      <div className="input-row">
        <input
          aria-label="Your name"
          placeholder="Your name"
          autoComplete="off"
          value={identity.name}
          disabled={!saved || busy}
          onChange={(event) => setIdentity({ ...identity, name: event.target.value })}
        />
        <input
          type="email"
          aria-label="Your email"
          placeholder="you@example.com"
          autoComplete="off"
          value={identity.email}
          disabled={!saved || busy}
          onChange={(event) => setIdentity({ ...identity, email: event.target.value })}
        />
      </div>
      <small>GitHub shows this email publicly. Its no-reply address keeps yours private.</small>
      <div className="settings-save">
        {status && (
          <span className="settings-status" role="status">
            {status}
          </span>
        )}
        {email && (
          <button
            disabled={!saved || busy}
            onClick={() => setIdentity({ name: account.name || account.login, email })}
          >
            Use GitHub details
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !changed || !next.name || !next.email}
          onClick={() => {
            setBusy(true);
            setStatus('');
            void api
              .saveIdentity(next)
              .then(() => {
                setSaved(next);
                setIdentity(next);
                setStatus('Saved.');
              })
              .catch((error) => onError(errorMessage(error)))
              .finally(() => setBusy(false));
          }}
        >
          Save
        </button>
      </div>
    </SettingsSection>
  );
}
