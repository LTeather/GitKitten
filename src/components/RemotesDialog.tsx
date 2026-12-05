import { useState, type FormEvent } from 'react';
import type { Mutation, Snapshot } from '../types';
import { Modal } from './Modal';

interface Props {
  snapshot: Snapshot;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** List, add, rename and remove the repository's remotes. */
export function RemotesDialog({ snapshot, busy, onMutate, onClose }: Props) {
  const [name, setName] = useState(snapshot.remotes.length ? '' : 'origin');
  const [url, setUrl] = useState('');
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await onMutate({ action: 'remote_add', value: name.trim(), target: url.trim() })) {
      setName('');
      setUrl('');
    }
  }
  async function rename(event: FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const target = renaming.to.trim();
    if (await onMutate({ action: 'remote_rename', value: renaming.from, target }))
      setRenaming(null);
  }

  return (
    <Modal title="Remotes" className="remotes-dialog" onClose={onClose}>
      <ul className="remote-list" aria-label="Remotes">
        {snapshot.remotes.map((remote) => (
          <li key={remote}>
            {renaming?.from === remote ? (
              <form className="remote-rename" onSubmit={(event) => void rename(event)}>
                <input
                  autoFocus
                  aria-label={`New name for ${remote}`}
                  value={renaming.to}
                  onChange={(event) => setRenaming({ from: remote, to: event.target.value })}
                />
                <button type="button" disabled={busy} onClick={() => setRenaming(null)}>
                  Cancel
                </button>
                <button className="primary" disabled={busy || !renaming.to.trim()}>
                  Rename
                </button>
              </form>
            ) : removing === remote ? (
              <div className="remote-confirm" role="group" aria-label={`Remove ${remote}`}>
                <span>
                  Remove <strong>{remote}</strong>? Its remote branches disappear from GitKitten;
                  nothing changes on the server.
                </span>
                <button disabled={busy} onClick={() => setRemoving(null)}>
                  Cancel
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() =>
                    void onMutate({ action: 'remote_remove', value: remote }).then(
                      (done) => done && setRemoving(null),
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ) : (
              <>
                <div className="remote-info">
                  <strong>{remote}</strong>
                  <small>{snapshot.remoteUrls[remote] ?? ''}</small>
                </div>
                <button
                  disabled={busy}
                  aria-label={`Rename ${remote}`}
                  onClick={() => setRenaming({ from: remote, to: remote })}
                >
                  Rename
                </button>
                <button
                  disabled={busy}
                  aria-label={`Remove ${remote}`}
                  onClick={() => setRemoving(remote)}
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
        {!snapshot.remotes.length && <li className="subtle-empty">No remotes yet.</li>}
      </ul>
      <form className="remote-add" onSubmit={(event) => void add(event)}>
        <h3>Add a remote</h3>
        <div className="remote-add-fields">
          <input
            aria-label="Remote name"
            placeholder="upstream"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <input
            aria-label="Remote URL"
            placeholder="https://github.com/owner/repository.git"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button className="primary" disabled={busy || !name.trim() || !url.trim()}>
            Add
          </button>
        </div>
      </form>
    </Modal>
  );
}
