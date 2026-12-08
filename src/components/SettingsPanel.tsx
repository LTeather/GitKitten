import { ChoicePicker } from './ChoicePicker';
import { AppearanceSettings } from './AppearanceSettings';
import { UpdateSettings } from './AppUpdates';
import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Github, Terminal, Code2 } from 'lucide-react';
import { SettingsSection } from './SettingsSection';
import { CommitSigning } from './CommitSigning';
import { GitHubLinks } from './GitHubLinks';
import { GitHubServer } from './GitHubServer';
import { GitIdentity } from './GitIdentity';
import { NotificationSettings, type NotificationChoices } from './NotificationSettings';
import { EDITORS } from '../editors';
import type { GitHubAuth } from '../hooks/useGitHubAuth';
import { errorMessage, type Appearance, type Settings } from '../types';
import { GitHubConnection } from './GitHubConnection';

interface Props {
  initial: Settings;
  gitVersion: string | null;
  /** Git is working, so the app must not be updated or restarted. */
  gitBusy: boolean;
  auth: GitHubAuth;
  onSave: (settings: Settings) => Promise<void>;
  /** Save just the editor choice, apart from unsaved Git edits. */
  onSaveEditor: (editor: string, editorPath: string) => Promise<void>;
  /** Save the GitHub server to sign in to. */
  onSaveGitHubServer: (host: string, clientId: string) => Promise<void>;
  onSaveAppearance: (appearance: Appearance) => Promise<void>;
  onSaveNotifications: (change: NotificationChoices) => Promise<void>;
  onError: (message: string) => void;
}

export function SettingsPanel({
  initial,
  gitVersion,
  gitBusy,
  auth,
  onSave,
  onSaveAppearance,
  onError,
  onSaveEditor,
  onSaveGitHubServer,
  onSaveNotifications,
}: Props) {
  const [settings, setSettings] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [editor, setEditor] = useState(initial.editor ?? 'vscode');
  const [editorPath, setEditorPath] = useState(initial.editorPath ?? '');
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorStatus, setEditorStatus] = useState('');
  return (
    <div className="settings-body">
      <AppearanceSettings appearance={initial} onSave={onSaveAppearance} onError={onError} />
      <NotificationSettings settings={initial} onSave={onSaveNotifications} onError={onError} />
      {/* Both start folded, except when they need attention: signed out, or no Git. */}
      <SettingsSection
        title="GitHub account"
        icon={<Github size={17} aria-hidden="true" />}
        open={!auth.account}
      >
        <GitHubConnection auth={auth} />
        {!auth.checking && !auth.login && (
          <GitHubServer
            host={initial.githubHost || 'github.com'}
            clientId={initial.githubClientId}
            signedIn={!!auth.account}
            onSave={onSaveGitHubServer}
            onError={onError}
          />
        )}
        <GitHubLinks onError={onError} />
      </SettingsSection>
      <GitIdentity
        account={auth.account}
        host={initial.githubHost || 'github.com'}
        onError={onError}
      />
      <SettingsSection
        title="Git executable"
        icon={<Terminal size={17} aria-hidden="true" />}
        open={!gitVersion}
      >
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
              void onSave({
                ...settings,
                theme: initial.theme,
                accentColor: initial.accentColor,
                reducedMotion: initial.reducedMotion,
              })
                .then(() => setStatus('Saved.'))
                .catch((error) => onError(errorMessage(error)))
                .finally(() => setBusy(false));
            }}
          >
            Save
          </button>
        </div>
      </SettingsSection>
      <SettingsSection title="External editor" icon={<Code2 size={17} aria-hidden="true" />}>
        <p>
          Used by Open in editor. Other editors are started with the file as their only argument.
        </p>
        <div className="input-row">
          <ChoicePicker
            label="External editor"
            value={editor}
            choices={EDITORS.map((item) => ({ value: item.id, label: item.name }))}
            onChange={setEditor}
          />
        </div>
        {editor === 'custom' && (
          <div className="input-row editor-path">
            <input
              aria-label="Editor program"
              placeholder="Choose the editor's program"
              value={editorPath}
              onChange={(event) => setEditorPath(event.target.value)}
            />
            <button
              onClick={() =>
                void open({ title: 'Select your editor', multiple: false })
                  .then((path) => {
                    if (typeof path === 'string') setEditorPath(path);
                  })
                  .catch((error) => onError(errorMessage(error)))
              }
            >
              Browse
            </button>
          </div>
        )}
        <div className="settings-save">
          {editorStatus && (
            <span className="settings-status" role="status">
              {editorStatus}
            </span>
          )}
          <button
            className="primary"
            disabled={
              editorBusy ||
              (editor === 'custom' && !editorPath.trim()) ||
              (editor === (initial.editor ?? 'vscode') && editorPath === (initial.editorPath ?? ''))
            }
            onClick={() => {
              setEditorBusy(true);
              void onSaveEditor(editor, editor === 'custom' ? editorPath.trim() : '')
                .then(() => setEditorStatus('Saved.'))
                .catch((error) => onError(errorMessage(error)))
                .finally(() => setEditorBusy(false));
            }}
          >
            Save
          </button>
        </div>
      </SettingsSection>
      <CommitSigning onError={onError} />
      <UpdateSettings busy={gitBusy} />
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
