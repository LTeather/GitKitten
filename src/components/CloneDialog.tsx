import { ChoicePicker } from './ChoicePicker';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { BookMarked, LockKeyhole, RefreshCw, Search } from 'lucide-react';
import { api } from '../api';
import { displayPath, repositoryName } from '../paths';
import { errorMessage } from '../types';
import { Modal } from './Modal';
import { Spinner } from './Spinner';
import { TransferBar, transferText } from './TransferBar';
import { useTransfer } from '../hooks/useTransfer';

interface Repository {
  id: number;
  full_name: string;
  private: boolean;
  clone_url: string;
  ssh_url: string;
}

const PER_PAGE = 50;
const MAX_PAGES = 10;
const PARENT_KEY = 'gitkitten.cloneParent';
const TRANSPORT_KEY = 'gitkitten.cloneTransport';

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Remembering the last choice is only a convenience.
  }
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

/** The folder new clones and repositories last went into. */
export const recallParent = () => recall(PARENT_KEY);
export const rememberParent = (folder: string) => remember(PARENT_KEY, folder);

/** The folder holding `path`, keeping the platform's separators. */
export const parentFolder = (path: string) =>
  path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');
/** `name` inside `folder`, using the folder's own separator style. */
export const joinPath = (folder: string, name: string) => {
  if (!folder) return name;
  const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
  return `${folder.replace(/[\\/]+$/, '')}${separator}${name}`;
};
/** The folder name a clone of `url` gets by default. */
export const cloneName = (url: string) => repositoryName(url.trim()).replace(/\.git$/, '');

interface Props {
  /** A URL to start with, such as one chosen in the GitHub panel. */
  initialUrl: string;
  recentRepositories: string[];
  busy: boolean;
  onClose: () => void;
  onClone: (destination: string, url: string) => Promise<void>;
}

/**
 * Clone one of your GitHub repositories, or any HTTPS or SSH URL, into a
 * chosen folder. Lists come from the signed-in account, newest activity first.
 */
export function CloneDialog({ initialUrl, recentRepositories, busy, onClose, onClone }: Props) {
  const [repos, setRepos] = useState<Repository[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState(0);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [transport, setTransport] = useState<'https' | 'ssh'>(() =>
    recall(TRANSPORT_KEY) === 'ssh' ? 'ssh' : 'https',
  );
  const [url, setUrl] = useState(initialUrl);
  const [parent, setParent] = useState(() =>
    displayPath(
      recallParent() || (recentRepositories[0] ? parentFolder(recentRepositories[0]) : ''),
    ),
  );
  // The destination follows the chosen repository until the user edits it.
  const [customPath, setCustomPath] = useState<string | null>(null);
  const destination = customPath ?? (cloneName(url) ? joinPath(parent, cloneName(url)) : '');
  const request = useRef(0);
  // The folder being cloned into, whatever the fields say meanwhile.
  const [target, setTarget] = useState('');
  const transfer = useTransfer(target, busy);

  // Load every page of the account's repositories, up to a sensible limit.
  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError('');
    void (async () => {
      const all: Repository[] = [];
      try {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const batch = (await api.github('repos', page)) as Repository[];
          if (current !== request.current) return;
          all.push(...batch);
          setRepos([...all]);
          if (batch.length < PER_PAGE) break;
        }
      } catch (caught) {
        if (current === request.current) setError(errorMessage(caught));
      } finally {
        if (current === request.current) setLoading(false);
      }
    })();
  }, [generation]);

  const shown = useMemo(
    () => repos.filter((repo) => repo.full_name.toLowerCase().includes(filter.toLowerCase())),
    [repos, filter],
  );
  const groups = useMemo(() => {
    const owners = new Map<string, { owner: string; repos: Repository[] }>();
    for (const repo of shown) {
      const owner = repo.full_name.split('/')[0];
      const key = owner.toLowerCase();
      if (!owners.has(key)) owners.set(key, { owner, repos: [] });
      owners.get(key)!.repos.push(repo);
    }
    return [...owners.values()].sort((a, b) => a.owner.localeCompare(b.owner));
  }, [shown]);
  const choose = (repo: Repository) => {
    setSelected(repo.full_name);
    setUrl(transport === 'ssh' ? repo.ssh_url : repo.clone_url);
    setCustomPath(null);
  };
  const changeTransport = (next: 'https' | 'ssh') => {
    setTransport(next);
    remember(TRANSPORT_KEY, next);
    const repo = repos.find((item) => item.full_name === selected);
    if (repo) setUrl(next === 'ssh' ? repo.ssh_url : repo.clone_url);
  };
  async function chooseFolder() {
    const folder = await open({
      directory: true,
      title: 'Choose where to clone the repository',
      defaultPath: parent || undefined,
    });
    if (typeof folder === 'string' && folder) {
      setParent(folder);
      setCustomPath(null);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!url.trim() || !destination.trim()) return;
    rememberParent(parentFolder(destination));
    setTarget(destination.trim());
    await onClone(destination.trim(), url.trim());
  }

  return (
    <Modal title="Clone a repository" className="clone-dialog" onClose={() => !busy && onClose()}>
      <form onSubmit={(event) => void submit(event)}>
        <div className="clone-filter">
          <label className="clone-search search-field">
            <Search size={14} />
            <input
              autoFocus
              aria-label="Filter your repositories"
              placeholder="Filter your repositories"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          <button
            type="button"
            aria-label="Refresh repositories"
            data-tooltip="Refresh repositories"
            disabled={loading}
            onClick={() => setGeneration((value) => value + 1)}
          >
            {loading ? <Spinner size={15} /> : <RefreshCw size={15} />}
          </button>
        </div>
        <h3 className="clone-heading">Your repositories</h3>
        <ul className="clone-list" aria-label="Your repositories" aria-busy={loading}>
          {groups.map(({ owner, repos }) => (
            <li key={owner} className="clone-owner-group">
              <h4>{owner}</h4>
              <ul aria-label={`${owner} repositories`}>
                {repos.map((repo) => (
                  <li key={repo.full_name}>
                    <button
                      type="button"
                      aria-pressed={selected === repo.full_name}
                      aria-label={repo.full_name}
                      onClick={() => choose(repo)}
                    >
                      {repo.private ? (
                        <LockKeyhole
                          size={14}
                          aria-label="Private"
                          data-tooltip="Private repository"
                        />
                      ) : (
                        <BookMarked
                          size={14}
                          aria-label="Public"
                          data-tooltip="Public repository"
                        />
                      )}
                      <span>{repo.full_name.slice(owner.length + 1)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {!shown.length && (
            <li className={`subtle-empty${loading ? ' loading-message' : ''}`}>
              {loading
                ? 'Loading your repositories…'
                : error
                  ? `Couldn't load repositories: ${error}`
                  : filter
                    ? 'No repositories match.'
                    : 'No repositories found.'}
            </li>
          )}
        </ul>
        <div className="clone-fields">
          {/* A div, not a label: a label names only its first control (the select). */}
          <div className="dialog-field">
            <span className="clone-url-label">
              <label htmlFor="clone-url">Repository URL</label>
              <ChoicePicker
                label="Clone with"
                value={transport}
                choices={[
                  { value: 'https', label: 'HTTPS' },
                  { value: 'ssh', label: 'SSH' },
                ]}
                onChange={(value) => changeTransport(value as 'https' | 'ssh')}
              />
            </span>
            <input
              id="clone-url"
              type="text"
              autoComplete="off"
              required
              placeholder="https://github.com/you/project.git or git@github.com:you/project.git"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setSelected(null);
              }}
            />
          </div>
          <label className="dialog-field">
            Local path
            <span className="clone-path">
              <input
                type="text"
                autoComplete="off"
                required
                placeholder="Choose a folder"
                value={destination}
                onChange={(event) => setCustomPath(event.target.value)}
              />
              <button type="button" onClick={() => void chooseFolder()}>
                Choose…
              </button>
            </span>
          </label>
        </div>
        {busy && (
          <div className="clone-progress">
            <span>
              {transfer.cancelling
                ? 'Cancelling…'
                : transfer.progress
                  ? transferText(transfer.progress)
                  : 'Connecting…'}
              {!transfer.cancelling && <small>{transfer.progress?.detail}</small>}
            </span>
            <TransferBar label="Cloning" progress={transfer.progress} />
          </div>
        )}
        <div className="modal-actions">
          {busy ? (
            <button
              type="button"
              disabled={transfer.cancelling}
              onClick={() => void transfer.cancel()}
            >
              Cancel clone
            </button>
          ) : (
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          )}
          <button className="primary" disabled={busy || !url.trim() || !destination.trim()}>
            {busy && <Spinner />}
            {busy ? 'Cloning…' : 'Clone'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
