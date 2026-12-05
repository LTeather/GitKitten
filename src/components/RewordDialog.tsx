import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Commit, Mutation } from '../types';
import { Modal } from './Modal';

interface Props {
  path: string;
  commit: Commit;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Edit the message of an unpushed commit; its changes stay as they are. */
export function RewordDialog({ path, commit, busy, onMutate, onClose }: Props) {
  const [summary, setSummary] = useState(commit.subject);
  const [description, setDescription] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let current = true;
    void api
      .details(path, commit.oid)
      .then((details) => {
        if (!current) return;
        const [first = '', ...rest] = details.message.split('\n');
        setSummary(first);
        setDescription(rest.join('\n').trim());
      })
      .catch(() => {
        /* Keep the subject from the history. */
      })
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, [path, commit.oid]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = description.trim()
      ? `${summary.trim()}\n\n${description.trim()}`
      : summary.trim();
    if (await onMutate({ action: 'commit_reword', value: commit.oid, target: message })) onClose();
  }

  return (
    <Modal
      title={`Edit message of ${commit.oid.slice(0, 7)}`}
      className="reword-dialog"
      initialFocus="input"
      onClose={onClose}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="reword-fields">
          <label htmlFor="reword-summary">Summary</label>
          <input
            id="reword-summary"
            required
            autoComplete="off"
            value={summary}
            disabled={!loaded}
            onChange={(event) => setSummary(event.target.value)}
          />
          <label htmlFor="reword-description">Description</label>
          <textarea
            id="reword-description"
            rows={6}
            value={description}
            disabled={!loaded}
            onChange={(event) => setDescription(event.target.value)}
          />
          <p>
            This commit and the later ones on this branch get new IDs. Their changes, authors and
            dates stay the same, and your working changes are not touched.
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !loaded || !summary.trim()}>
            {busy ? 'Working…' : 'Save message'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
