import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Commit, Mutation } from '../types';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

/** Rewriting pushed commits changes shared history; the user must agree first. */
export function PushedWarning({
  confirmed,
  onConfirm,
  count,
}: {
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
  count?: number;
}) {
  return (
    <div className="notice pushed-warning" role="alert">
      <p>
        {count && count > 1 ? `${count} of these commits are` : 'This commit is'} already on the
        remote. Rewriting changes shared history: you will need Force push (with lease) from the
        sync menu, and anyone who pulled them will have to reset their copy.
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
        />
        Rewrite pushed history
      </label>
    </div>
  );
}

interface Props {
  path: string;
  commit: Commit;
  busy: boolean;
  /** A remote branch already has it: rewriting needs confirming, then a force push. */
  pushed?: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Edit the message of a commit; its changes stay as they are. */
export function RewordDialog({ path, commit, busy, pushed = false, onMutate, onClose }: Props) {
  const [confirmed, setConfirmed] = useState(false);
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
    if (pushed && !confirmed) return;
    const request = { action: 'commit_reword', value: commit.oid, target: message };
    if (await onMutate(pushed ? { ...request, force: true } : request)) onClose();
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
          {pushed && <PushedWarning confirmed={confirmed} onConfirm={setConfirmed} />}
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || !loaded || !summary.trim() || (pushed && !confirmed)}
          >
            {busy && <Spinner />}
            {busy ? 'Working…' : 'Save message'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
