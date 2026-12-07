import { useEffect, useState, type FormEvent } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { api } from '../api';
import { displayPath } from '../paths';
import { errorMessage, type StarterFiles } from '../types';
import { ChoicePicker } from './ChoicePicker';
import { joinPath, parentFolder, recallParent, rememberParent } from './CloneDialog';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  recentRepositories: string[];
  busy: boolean;
  onClose: () => void;
  onCreate: (destination: string, files: StarterFiles) => Promise<void>;
}

/** Names every system accepts as a folder. */
const validName = (name: string) =>
  !!name &&
  name.length <= 100 &&
  // eslint-disable-next-line no-control-regex
  !/[<>:"/\\|?*\u0000-\u001f]|[. ]$/.test(name);

/** Start a repository in a folder, with a README, .gitignore and licence if wanted. */
export function NewRepositoryDialog({ recentRepositories, busy, onClose, onCreate }: Props) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState(() =>
    displayPath(
      recallParent() || (recentRepositories[0] ? parentFolder(recentRepositories[0]) : ''),
    ),
  );
  const [readme, setReadme] = useState(true);
  const [gitignore, setGitignore] = useState('');
  const [license, setLicense] = useState('');
  const [ignores, setIgnores] = useState<string[]>([]);
  const [licenses, setLicenses] = useState<{ key: string; name: string }[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void Promise.all([
      api.github<string[]>('gitignores'),
      api.github<{ key: string; name: string }[]>('licenses'),
    ])
      .then(([ignores, licenses]) => {
        if (!current) return;
        setIgnores(ignores);
        setLicenses(licenses);
      })
      .catch((caught) => current && setError(errorMessage(caught)));
    return () => {
      current = false;
    };
  }, []);
  const valid = validName(name.trim());
  const destination = valid && parent.trim() ? joinPath(parent.trim(), name.trim()) : '';

  async function chooseFolder() {
    const folder = await open({
      directory: true,
      title: 'Choose where to create the repository',
      defaultPath: parent || undefined,
    });
    if (typeof folder === 'string' && folder) setParent(folder);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!destination) return;
    rememberParent(parent.trim());
    await onCreate(destination, {
      readme,
      ...(gitignore ? { gitignore } : {}),
      ...(license ? { license } : {}),
    });
  }

  return (
    <Modal
      title="New repository"
      className="new-repository-dialog"
      initialFocus="input"
      onClose={() => !busy && onClose()}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="reword-fields">
          <label htmlFor="new-name">Name</label>
          <input
            id="new-name"
            required
            autoComplete="off"
            placeholder="my-project"
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
          {!valid && name.trim() && <p role="alert">A folder cannot have this name.</p>}
          <label htmlFor="new-parent">Create in</label>
          <span className="new-repository-parent">
            <input
              id="new-parent"
              required
              autoComplete="off"
              placeholder="Choose a folder"
              value={parent}
              disabled={busy}
              onChange={(event) => setParent(event.target.value)}
            />
            <button type="button" disabled={busy} onClick={() => void chooseFolder()}>
              Choose…
            </button>
          </span>
          <label className="publish-private">
            <input
              type="checkbox"
              checked={readme}
              disabled={busy}
              onChange={(event) => setReadme(event.target.checked)}
            />
            Add a README
          </label>
          <div className="new-repository-templates">
            <div>
              <span>.gitignore</span>
              <ChoicePicker
                label=".gitignore"
                value={gitignore}
                disabled={busy || !ignores.length}
                choices={[
                  { value: '', label: 'None' },
                  ...ignores.map((item) => ({ value: item, label: item })),
                ]}
                onChange={setGitignore}
              />
            </div>
            <div>
              <span>Licence</span>
              <ChoicePicker
                label="Licence"
                value={license}
                disabled={busy || !licenses.length}
                choices={[
                  { value: '', label: 'None' },
                  ...licenses.map((item) => ({ value: item.key, label: item.name })),
                ]}
                onChange={setLicense}
              />
            </div>
          </div>
          {error && (
            <div className="notice error" role="alert">
              Templates are not available: {error}
            </div>
          )}
          <p>
            {destination ? (
              <>
                Uses <code>{destination}</code>. If it already has files, they are kept.
              </>
            ) : (
              'The new files are yours to review before the first commit.'
            )}
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !destination}>
            {busy && <Spinner />}
            {busy ? 'Creating…' : 'Create repository'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
