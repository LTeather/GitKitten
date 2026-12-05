import { AppearanceSettings } from './AppearanceSettings';
import { UpdateSettings } from './AppUpdates';
import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Github } from 'lucide-react';
import { SettingsSection } from './SettingsSection';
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
      {/* Both start folded, except when they need attention: signed out, or no Git. */}
      <SettingsSection title="GitHub account" icon={<Github size={17} />} open={!auth.account}>
        <GitHubConnection auth={auth} />
        <small>Tokens stay in your OS credential vault.</small>
      </SettingsSection>
      <SettingsSection title="Git executable" open={!gitVersion}>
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
        {/* Only the Git executable needs saving; everything else applies at once. */}
        <div className="settings-save">
          {status && (
            <span className="settings-status" role="status">
              {status}
            </span>
          )}
          <button
            className="primary"
            disabled={busy || settings.gitExecutable === initial.gitExecutable}
            onClick={() => {
              setBusy(true);
              void onSave({ ...settings, theme: initial.theme, accentColor: initial.accentColor })
                .then(() => setStatus('Saved.'))
                .catch((error) => onError(errorMessage(error)))
                .finally(() => setBusy(false));
            }}
          >
            Save
          </button>
        </div>
      </SettingsSection>
      <UpdateSettings />
      <footer className="settings-about">
        <div className="brand">
          <img src="/brand/gitkitten-logo.png" alt="" />
          <span>
            Git<span>Kitten</span>
          </span>
        </div>
        <small>GitKitten version {__APP_VERSION__}</small>
      </footer>
    </div>
  );
}
