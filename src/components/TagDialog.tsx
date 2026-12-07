import { useState, type FormEvent } from 'react';
import type { Mutation } from '../types';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  title: string;
  /** The commit to tag; HEAD when absent. */
  base?: string;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Git's rules for a tag name, roughly: no spaces, control or special characters. */
const validName = (name: string) =>
  /^[^\s~^:?*[\\\x00-\x1f\x7f]+$/.test(name) &&
  !name.startsWith('-') &&
  !name.startsWith('/') &&
  !name.endsWith('/') &&
  !name.endsWith('.') &&
  !name.endsWith('.lock') &&
  !name.includes('..') &&
  !name.includes('@{');

/** Create a lightweight tag, or an annotated one when a message is given. */
export function TagDialog({ title, base, busy, onMutate, onClose }: Props) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const trimmed = name.trim();
  const valid = validName(trimmed);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const done = await onMutate({
      action: 'tag_create',
      value: trimmed,
      ...(message.trim() ? { target: message.trim() } : {}),
      ...(base ? { base } : {}),
    });
    if (done) onClose();
  }

  return (
    <Modal title={title} className="tag-dialog" initialFocus="input" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <div className="reword-fields">
          <label htmlFor="tag-name">Tag name</label>
          <input
            id="tag-name"
            required
            autoComplete="off"
            placeholder="v1.0.0"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {trimmed && !valid && (
            <p role="alert">Use a name without spaces or the characters ~ ^ : ? * [ \.</p>
          )}
          <label htmlFor="tag-message">Message (optional)</label>
          <textarea
            id="tag-message"
            rows={4}
            placeholder="Release notes or a short description"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <p>
            With a message the tag is annotated: it records who made it and when, like a release. It
            is signed if your Git configuration signs tags.
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !valid}>
            {busy && <Spinner />}
            {busy ? 'Creating tag…' : 'Create tag'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
