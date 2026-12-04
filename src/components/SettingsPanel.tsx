import { AppearanceSettings } from './AppearanceSettings';
import { UpdateSettings } from './AppUpdates';
import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Github } from 'lucide-react';
import type { GitHubAuth } from '../hooks/useGitHubAuth';
import { errorMessage, type Appearance, type Settings } from '../types';
import { GitHubConnection } from './GitHubConnection';

interface Props {
  initial: Settings;
  gitVersion: string | null;
  auth: GitHubAuth;
  onSave: (settings: Settings) => Promise<void>;
  onSaveAppearance: (appearance: Appearance) => Promise<void>;
  onError: (message: string) => void;
}

export function SettingsPanel({
  initial,
  gitVersion,
  auth,
  onSave,
  onSaveAppearance,
  onError,
}: Props) {
  const [settings, setSettings] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  return (
    <div className="settings-body">
      <AppearanceSettings appearance={initial} onSave={onSaveAppearance} onError={onError} />
      <section>
        <h3>Git executable</h3>
        <p>Use your installed Git, SSH agent and credential helpers.</p>
        <div className="input-row">
          <input
            aria-label="Git executable"
            value={settings.gitExecutable}
            onChange={(event) => setSettings({ ...settings, gitExecutable: event.target.value })}
          />
          <button
            onClick={() =>
              void open({ title: 'Select Git executable', multiple: false })
                .then((path) => {
                  if (typeof path === 'string') setSettings({ ...settings, gitExecutable: path });
                })
                .catch((error) => onError(errorMessage(error)))
            }
          >
            Browse
          </button>
        </div>
        <small>
          {gitVersion || 'Git not found. Install Git and restart, or select its executable.'}
        </small>
      </section>
      <section>
        <h3>
          <Github size={17} />
          GitHub account
        </h3>
        <GitHubConnection auth={auth} />
        <small>Tokens stay in your OS credential vault.</small>
      </section>
      <UpdateSettings />
      {status && (
        <p className="settings-status" role="status">
          {status}
        </p>
      )}
      <div className="modal-actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onSave({ ...settings, theme: initial.theme, accentColor: initial.accentColor })
              .then(() => setStatus('Settings saved.'))
              .catch((error) => onError(errorMessage(error)))
              .finally(() => setBusy(false));
          }}
        >
          Save settings
        </button>
      </div>
    </div>
  );
}
