import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { api } from '../api';
import { errorMessage, type Diff, type Mutation, type Stash, type StashDetails } from '../types';
import { Modal } from './Modal';
import { FileIcon } from './FileIcon';
import { FileStatusIcon } from './FileStatusIcon';
import { LineCounts, totalLines } from './LineCounts';
import { DiffViewer } from './DiffViewer';

interface Props {
  path: string;
  initialName: string;
  stashes: Stash[];
  branch: string;
  busy: boolean;
  operation: string | null;
  mutationError: string;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

export function StashDialog({
  path,
  initialName,
  stashes,
  branch,
  busy,
  operation,
  mutationError,
  onMutate,
  onClose,
}: Props) {
  const [name, setName] = useState(initialName);
  const [details, setDetails] = useState<StashDetails | null>(null);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState('');
  const [actionFailed, setActionFailed] = useState(false);
  const [confirmDrop, setConfirmDrop] = useState(false);
  const [acting, setActing] = useState(false);
  const blocked = busy || acting;
  const file = details?.files.find((file) => file.path === filePath);

  useEffect(() => {
    let current = true;
    setDetails(null);
    setFilePath(null);
    setError('');
    setConfirmDrop(false);
    setActionFailed(false);
    void api
      .stashDetails(path, name)
      .then((next) => {
        if (!current) return;
        setDetails(next);
        setFilePath(next.files[0]?.path ?? null);
      })
      .catch((error) => {
        if (current) setError(errorMessage(error));
      });
    return () => {
      current = false;
    };
  }, [path, name]);

  useEffect(() => {
    let current = true;
    setDiff(null);
    if (!file || !details) return;
    void api
      .diff(path, file.path, 'stash', details.oid)
      .then((next) => {
        if (current) setDiff(next);
      })
      .catch((error) => {
        if (current) setDiff({ text: errorMessage(error), binary: true, truncated: false });
      });
    return () => {
      current = false;
    };
  }, [path, details, file]);

  async function run(action: string) {
    if (!details || blocked || operation) return;
    setActing(true);
    setActionFailed(false);
    try {
      const done = await onMutate({ action, value: name, expected: details.oid });
      if (done) onClose();
      else setActionFailed(true);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setActing(false);
    }
  }

  return (
    <Modal
      title="Stashed changes"
      className="stash-dialog"
      onClose={() => {
        if (!blocked) onClose();
      }}
    >
      <div className="stash-preview-summary">
        <label>
          Saved stash
          <span className="stash-picker">
            <select
              aria-label="Saved stash"
              value={name}
              disabled={blocked}
              onChange={(event) => setName(event.target.value)}
            >
              {stashes.map((stash) => (
                <option value={stash.name} key={stash.name}>
                  {stash.message}
                </option>
              ))}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </span>
        </label>
        <p>
          Preview saved work before restoring it to {branch}. Restoring deletes the stash after
          success. If there are conflicts, the stash is kept for recovery.
        </p>
        {details && (
          <div className="stash-preview-count">
            <strong>{details.files.length} changed files</strong>
            <LineCounts {...totalLines(details.files)} />
          </div>
        )}
      </div>
      {(error || actionFailed) && (
        <div className="notice error" role="alert">
          {error ||
            mutationError ||
            'The stash could not be restored. It has been kept for recovery.'}
        </div>
      )}
      <div className="stash-preview-content">
        <nav className="stash-preview-files" aria-label="Stashed files">
          {!details && !error && (
            <p className="subtle-empty" role="status">
              Loading stashed changes…
            </p>
          )}
          {details?.files.map((change) => (
            <button
              key={change.path}
              className={filePath === change.path ? 'active' : ''}
              aria-pressed={filePath === change.path}
              onClick={() => setFilePath(change.path)}
            >
              <FileIcon path={change.path} />
              <span>{change.path}</span>
              <LineCounts additions={change.additions} deletions={change.deletions} />
              <FileStatusIcon file={change} />
            </button>
          ))}
        </nav>
        {file ? (
          <DiffViewer
            selection={{ file, source: 'stash', oid: details!.oid }}
            diff={diff}
            onClose={() => setFilePath(null)}
          />
        ) : (
          <p className="subtle-empty">
            {details?.files.length
              ? 'Select a file to see its saved changes.'
              : details
                ? 'No file changes in this stash.'
                : ''}
          </p>
        )}
      </div>
      {confirmDrop && (
        <p className="notice error" role="alert">
          Permanently delete this stash? This cannot be undone.
        </p>
      )}
      <div className="modal-actions">
        {confirmDrop ? (
          <>
            <button disabled={blocked} onClick={() => setConfirmDrop(false)}>
              Cancel
            </button>
            <button
              className="danger"
              disabled={blocked || !!operation || !details}
              onClick={() => void run('stash_drop')}
            >
              Delete stash
            </button>
          </>
        ) : (
          <>
            <button
              className="danger-text"
              disabled={blocked || !!operation || !details}
              onClick={() => setConfirmDrop(true)}
            >
              Delete stash
            </button>
            <button
              className="primary"
              disabled={blocked || !!operation || !details}
              onClick={() => void run('stash_pop')}
            >
              Restore changes
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
