import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { api } from '../api';
import { errorMessage, shortRef, type Linked, type Mutation, type Snapshot } from '../types';
import { Modal } from './Modal';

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
                  <code>{worktree.path}</code>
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
                        aria-label={`Remove worktree ${worktree.path}`}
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
            {!linked && <li className="subtle-empty">Loading…</li>}
          </ul>
          {removing && (
            <small className="linked-note">
              Removes the folder. Git refuses if it has uncommitted changes; the branch stays.
            </small>
          )}
          <form className="linked-add" onSubmit={(event) => void add(event)}>
            <label htmlFor="worktree-branch">Branch</label>
            <input
              id="worktree-branch"
              list="worktree-branches"
              placeholder="An existing branch, or a new name"
              autoComplete="off"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
            />
            <datalist id="worktree-branches">
              {branches.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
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
                      {submodule.state !== 'uninitialized' && (
                        <button
                          aria-label={`Open submodule ${submodule.path}`}
                          onClick={() =>
                            onOpen(`${snapshot.root.replace(/[\\/]+$/, '')}/${submodule.path}`)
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
        </section>

        <section aria-labelledby="lfs-heading">
          <h3 id="lfs-heading">Git LFS</h3>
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
