import type { FormEvent } from 'react';
import type { Appearance, Mutation, Settings } from '../types';
import { Modal } from './Modal';
import { SettingsPanel } from './SettingsPanel';
import type { NotificationChoices } from './NotificationSettings';
import type { GitHubAuth } from '../hooks/useGitHubAuth';
import { Spinner } from './Spinner';
export type Dialog =
  | { kind: 'settings' }
  | { kind: 'clone'; remote: string }
  | { kind: 'new' }
  | {
      kind: 'input';
      action: string;
      title: string;
      placeholder: string;
      /** Commit to start a new branch or tag from, instead of HEAD. */
      base?: string;
      /** For branch_rename: the branch being renamed (the input is its new name). */
      rename?: string;
      /** For stash_save: stash only these files. */
      paths?: string[];
    }
  | { kind: 'confirm'; title: string; message: string; request: Mutation }
  | null;

interface Props {
  dialog: Exclude<Dialog, null | { kind: 'new' }>;
  settings: Settings;
  auth: GitHubAuth;
  gitVersion: string | null;
  dialogValue: string;
  dialogBusy: boolean;
  operationBusy: boolean;
  /** What the running action is doing, or empty. */
  working: string;
  remotes?: string[];
  error: string;
  onSaveSettings: (settings: Settings) => Promise<void>;
  onSaveAppearance: (appearance: Appearance) => Promise<void>;
  onSaveEditor: (editor: string, editorPath: string) => Promise<void>;
  onSaveGitHubServer: (host: string, clientId: string) => Promise<void>;
  onSaveNotifications: (change: NotificationChoices) => Promise<void>;
  onError: (message: string) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => Promise<void>;
  onValue: (value: string) => void;
}
export function CommandDialog({
  dialog,
  settings,
  auth,
  gitVersion,
  dialogValue,
  dialogBusy,
  operationBusy,
  remotes,
  error,
  onSaveSettings,
  onSaveAppearance,
  onSaveEditor,
  working,
  onSaveGitHubServer,
  onSaveNotifications,
  onError,
  onClose,
  onSubmit,
  onValue,
}: Props) {
  return (
    <Modal
      initialFocus={dialog.kind === 'input' ? 'input' : undefined}
      title={
        dialog.kind === 'settings'
          ? 'Settings'
          : dialog.kind === 'clone'
            ? 'Clone a repository'
            : dialog.title
      }
      onClose={onClose}
    >
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {dialog.kind === 'settings' ? (
        <SettingsPanel
          initial={settings}
          auth={auth}
          gitVersion={gitVersion}
          gitBusy={!!working || dialogBusy}
          onSave={onSaveSettings}
          onSaveAppearance={onSaveAppearance}
          onSaveEditor={onSaveEditor}
          onSaveGitHubServer={onSaveGitHubServer}
          onSaveNotifications={onSaveNotifications}
          onError={onError}
        />
      ) : (
        <form onSubmit={(event) => void onSubmit(event)}>
          {dialog.kind === 'confirm' ? (
            <p className="dialog-description">{dialog.message}</p>
          ) : (
            <label className="dialog-field">
              {dialog.kind === 'clone' ? 'HTTPS or SSH repository URL' : dialog.placeholder}
              <input
                autoFocus
                required={dialog.kind !== 'input' || dialog.action !== 'stash_save'}
                type="text"
                autoComplete="off"
                value={dialogValue}
                onChange={(event) => onValue(event.target.value)}
                placeholder={
                  dialog.kind === 'input'
                    ? dialog.placeholder
                    : dialog.kind === 'clone'
                      ? 'git@github.com:you/project.git'
                      : ''
                }
              />
            </label>
          )}
          {dialog.kind === 'input' && dialog.action === 'push' && (
            <p className="dialog-description">
              Enter a configured remote name: {remotes?.join(', ') || 'none configured'}. This
              publishes the current branch and sets its upstream.
            </p>
          )}
          <div className="modal-actions">
            <button type="button" disabled={dialogBusy} onClick={onClose}>
              Cancel
            </button>
            <button
              className={dialog.kind === 'confirm' ? 'danger' : 'primary'}
              disabled={dialogBusy || operationBusy}
            >
              {dialogBusy && <Spinner />}
              {dialogBusy
                ? working || 'Working…'
                : dialog.kind === 'confirm'
                  ? 'Confirm'
                  : dialog.kind === 'clone'
                    ? 'Choose destination & clone'
                    : 'Continue'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
