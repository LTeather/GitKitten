import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { api } from '../api';
import { errorMessage, shortRef, type Linked, type Mutation, type Snapshot } from '../types';
import { displayPath } from '../paths';
import { Modal } from './Modal';
import { ChoicePicker } from './ChoicePicker';

interface Props {
  path: string;
  snapshot: Snapshot;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  /** Open another worktree as the current repository. */
  onOpen: (path: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
}

const SUBMODULE_STATES: Record<Linked['submodules'][number]['state'], string> = {
  ready: 'Up to date',
  uninitialized: 'Not checked out',
  changed: 'At a different commit',
  conflict: 'Has conflicts',
};

/** Linked worktrees, submodules and Git LFS for the open repository. */
export function LinkedDialog({ path, snapshot, busy, onMutate, onOpen, onError, onClose }: Props) {
  const [linked, setLinked] = useState<Linked | null>(null);
  const [branch, setBranch] = useState('');
  const [folder, setFolder] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [submoduleUrl, setSubmoduleUrl] = useState('');
  const [submodulePath, setSubmodulePath] = useState('');
  const [removeSubmodule, setRemoveSubmodule] = useState<string | null>(null);
  const [pattern, setPattern] = useState('');
  const load = useCallback(() => {
    void api
      .linked(path)
      .then(setLinked)
      .catch((error) => onError(errorMessage(error)));
  }, [path, onError]);
  useEffect(load, [load]);
  const branches = snapshot.references
    .filter((ref) => ref.name.startsWith('refs/heads/'))
    .map((ref) => shortRef(ref.name));

  async function run(request: Mutation) {
    const done = await onMutate(request);
    load();
    return done;
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    if (await run({ action: 'worktree_add', value: folder.trim(), target: branch.trim() })) {
      setBranch('');
      setFolder('');
    }
  }

  return (
    <Modal title="Worktrees and submodules" className="linked-dialog" onClose={onClose}>
      <div className="linked-body">
        <section aria-labelledby="worktrees-heading">
          <h3 id="worktrees-heading">Worktrees</h3>
          <p>Work on another branch in its own folder, without switching this one.</p>
          <ul className="linked-list" aria-label="Worktrees">
            {linked?.worktrees.map((worktree) => (
              <li key={worktree.path}>
                <div className="linked-name">
                  <code>{displayPath(worktree.path)}</code>
                  <small>
                    {worktree.branch ?? 'Detached HEAD'}
                    {worktree.main && ' · main worktree'}
                    {worktree.current && ' · open here'}
                    {worktree.locked && ' · locked'}
                    {worktree.prunable && ' · folder missing'}
                  </small>
                </div>
                {removing === worktree.path ? (
                  <div className="linked-actions" role="group" aria-label="Confirm removal">
                    <button disabled={busy} onClick={() => setRemoving(null)}>
                      Cancel
                    </button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        void run({ action: 'worktree_remove', value: worktree.path }).then(() =>
                          setRemoving(null),
                        )
                      }
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="linked-actions">
                    {!worktree.current && !worktree.prunable && (
                      <button onClick={() => onOpen(worktree.path)}>Open</button>
                    )}
                    {!worktree.main && !worktree.current && (
                      <button
                        aria-label={`Remove worktree ${displayPath(worktree.path)}`}
                        disabled={busy}
                        onClick={() => setRemoving(worktree.path)}
                      >
                        Remove…
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
            {!linked && <li className="subtle-empty loading-message">Loading…</li>}
          </ul>
          {removing && (
            <small className="linked-note">
              Removes the folder. Git refuses if it has uncommitted changes; the branch stays.
            </small>
          )}
          <form className="linked-add" onSubmit={(event) => void add(event)}>
            <label htmlFor="worktree-branch">Branch</label>
            <ChoicePicker
              label="Existing branch"
              value={branches.includes(branch) ? branch : ''}
              disabled={busy}
              choices={[
                { value: '', label: 'Choose an existing branch, or type a new name below' },
                ...branches.map((name) => ({ value: name, label: name })),
              ]}
              onChange={setBranch}
            />
            <input
              id="worktree-branch"
              placeholder="An existing branch, or a new name"
              autoComplete="off"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
            />
            <label htmlFor="worktree-folder">Folder</label>
            <div className="input-row">
              <input
                id="worktree-folder"
                placeholder="An empty or new folder"
                autoComplete="off"
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
              />
              <button
                type="button"
                onClick={() =>
                  void open({ title: 'Choose a folder for the worktree', directory: true })
                    .then((chosen) => {
                      if (typeof chosen === 'string') setFolder(chosen);
                    })
                    .catch((error) => onError(errorMessage(error)))
                }
              >
                Browse
              </button>
            </div>
            <button className="primary" disabled={busy || !branch.trim() || !folder.trim()}>
              Add worktree
            </button>
          </form>
        </section>

        <section aria-labelledby="submodules-heading">
          <h3 id="submodules-heading">Submodules</h3>
          {linked?.submodules.length ? (
            <>
              <ul className="linked-list" aria-label="Submodules">
                {linked.submodules.map((submodule) => (
                  <li key={submodule.path}>
                    <div className="linked-name">
                      <code>{submodule.path}</code>
                      <small>
                        {SUBMODULE_STATES[submodule.state]} · {submodule.oid.slice(0, 7)}
                      </small>
                    </div>
                    <div className="linked-actions">
                      {removeSubmodule === submodule.path ? (
                        <>
                          <span>Remove this checkout and stage its removal?</span>
                          <button disabled={busy} onClick={() => setRemoveSubmodule(null)}>
                            Cancel
                          </button>
                          <button
                            className="danger"
                            disabled={busy}
                            onClick={() =>
                              void run({ action: 'submodule_remove', value: submodule.path }).then(
                                (done) => {
                                  if (done) setRemoveSubmodule(null);
                                },
                              )
                            }
                          >
                            Confirm removal
                          </button>
                        </>
                      ) : (
                        <button
                          className="danger-text"
                          disabled={busy}
                          aria-label={`Remove submodule ${submodule.path}`}
                          onClick={() => setRemoveSubmodule(submodule.path)}
                        >
                          Remove…
                        </button>
                      )}
                      {submodule.state !== 'uninitialized' && (
                        <button
                          aria-label={`Open submodule ${submodule.path}`}
                          // Windows takes no forward slashes after its \\?\ prefix.
                          onClick={() =>
                            onOpen(
                              `${displayPath(snapshot.root).replace(/[\\/]+$/, '')}/${submodule.path}`,
                            )
                          }
                        >
                          Open
                        </button>
                      )}
                      {submodule.state !== 'ready' && (
                        <button
                          aria-label={`${submodule.state === 'uninitialized' ? 'Initialize' : 'Update'} submodule ${submodule.path}`}
                          disabled={busy}
                          onClick={() =>
                            void run({ action: 'submodule_update', value: submodule.path })
                          }
                        >
                          {submodule.state === 'uninitialized' ? 'Initialize' : 'Update'}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <button disabled={busy} onClick={() => void run({ action: 'submodule_update' })}>
                Update all submodules
              </button>
              <small className="linked-note">
                Checks out each submodule, and theirs, at the commit this repository records.
              </small>
            </>
          ) : (
            <p>This repository has no submodules.</p>
          )}
          <form
            className="linked-add"
            onSubmit={(event) => {
              event.preventDefault();
              void run({
                action: 'submodule_add',
                value: submoduleUrl.trim(),
                target: submodulePath.trim(),
              }).then((done) => {
                if (done) {
                  setSubmoduleUrl('');
                  setSubmodulePath('');
                }
              });
            }}
          >
            <label htmlFor="submodule-url">Submodule URL</label>
            <input
              id="submodule-url"
              value={submoduleUrl}
              onChange={(event) => setSubmoduleUrl(event.target.value)}
              placeholder="https://github.com/owner/library.git"
            />
            <label htmlFor="submodule-path">Submodule folder</label>
            <input
              id="submodule-path"
              value={submodulePath}
              onChange={(event) => setSubmodulePath(event.target.value)}
              placeholder="vendor/library"
            />
            <button
              className="primary"
              disabled={busy || !submoduleUrl.trim() || !submodulePath.trim()}
            >
              Add submodule
            </button>
          </form>
          <small className="linked-note">
            Adding or removing a submodule stages changes to commit. Removal refuses local changes
            and retains Git's stored module history.
          </small>
        </section>

        <section aria-labelledby="lfs-heading">
          <h3 id="lfs-heading">Git LFS</h3>
          {linked?.lfs.installed && (
            <>
              <button disabled={busy} onClick={() => void run({ action: 'lfs_install' })}>
                Initialize LFS for this repository
              </button>
              <pre className="lfs-tracking" aria-label="LFS tracking patterns">
                {linked.lfs.tracking || 'No tracked patterns.'}
              </pre>
              <form
                className="linked-add"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run({ action: 'lfs_track', value: pattern.trim() });
                }}
              >
                <label htmlFor="lfs-pattern">File pattern</label>
                <input
                  id="lfs-pattern"
                  value={pattern}
                  maxLength={1000}
                  onChange={(event) => setPattern(event.target.value)}
                  placeholder="*.psd"
                />
                <div className="button-row">
                  <button className="primary" disabled={busy || !pattern.trim()}>
                    Track pattern
                  </button>
                  <button
                    className="danger-text"
                    type="button"
                    disabled={busy || !pattern.trim()}
                    onClick={() => void run({ action: 'lfs_untrack', value: pattern.trim() })}
                  >
                    Untrack pattern
                  </button>
                </div>
              </form>
              <small className="linked-note">
                Commit .gitattributes to share these rules. Existing committed files are not
                migrated to LFS automatically.
              </small>
            </>
          )}
          {!linked ? null : !linked.lfs.used ? (
            <p>This repository does not store files in Git LFS.</p>
          ) : !linked.lfs.installed ? (
            <p>
              This repository stores large files in Git LFS, but Git LFS is not installed. Install
              it from git-lfs.com, then run git lfs install once.
            </p>
          ) : (
            <>
              <p>
                Large files are downloaded when you check out, pull or clone. Download them again if
                some show as small pointer files.
              </p>
              <button disabled={busy} onClick={() => void run({ action: 'lfs_pull' })}>
                Download LFS files
              </button>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
