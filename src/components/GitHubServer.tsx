import { ChoicePicker } from './ChoicePicker';
import { useState } from 'react';
import { errorMessage } from '../types';

interface Props {
  host: string;
  clientId: string;
  /** Changing server needs signing out first: tokens belong to one server. */
  signedIn: boolean;
  onSave: (host: string, clientId: string) => Promise<void>;
  onError: (message: string) => void;
}

const GITHUB_COM = 'github.com';

/** Choose github.com or a GitHub Enterprise Server to sign in to. */
export function GitHubServer({ host, clientId, signedIn, onSave, onError }: Props) {
  const [enterprise, setEnterprise] = useState(host !== GITHUB_COM);
  const [server, setServer] = useState(host === GITHUB_COM ? '' : host);
  const [client, setClient] = useState(host === GITHUB_COM ? '' : clientId);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  if (signedIn)
    return host === GITHUB_COM ? null : (
      <small>Signed in to {host}. Sign out to use a different server.</small>
    );
  const nextHost = enterprise ? server.trim() : GITHUB_COM;
  const nextClient = enterprise ? client.trim() : '';
  const changed = nextHost !== host || (enterprise && nextClient !== clientId);
  return (
    <div className="github-server">
      <label htmlFor="github-server-kind">Server</label>
      <ChoicePicker
        id="github-server-kind"
        label="Server"
        value={enterprise ? 'enterprise' : 'github'}
        choices={[
          { value: 'github', label: 'GitHub.com' },
          { value: 'enterprise', label: 'GitHub Enterprise Server' },
        ]}
        onChange={(value) => setEnterprise(value === 'enterprise')}
      />
      {enterprise && (
        <>
          <label htmlFor="github-server-host">Server address</label>
          <input
            id="github-server-host"
            placeholder="github.example.com"
            autoComplete="off"
            value={server}
            onChange={(event) => setServer(event.target.value)}
          />
          <label htmlFor="github-server-client">OAuth app client ID</label>
          <input
            id="github-server-client"
            placeholder="From an OAuth app on your server, with device flow enabled"
            autoComplete="off"
            value={client}
            onChange={(event) => setClient(event.target.value)}
          />
          <small>
            Ask your administrator for an OAuth app with device flow enabled. Its client ID is
            public; no secret is needed.
          </small>
        </>
      )}
      <div className="settings-save">
        {status && (
          <span className="settings-status" role="status">
            {status}
          </span>
        )}
        <button
          className="primary"
          disabled={busy || !changed || (enterprise && (!nextHost || !nextClient))}
          onClick={() => {
            setBusy(true);
            setStatus('');
            void onSave(nextHost, nextClient)
              .then(() => setStatus('Saved.'))
              .catch((error) => onError(errorMessage(error)))
              .finally(() => setBusy(false));
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}
