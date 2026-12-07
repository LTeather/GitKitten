import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Mutation } from '../types';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/** Patches over this size belong in a terminal; the backend enforces it too. */
const PATCH_LIMIT = 5 * 1024 * 1024;

/**
 * Paste a patch (from Copy as patch, git diff or git format-patch), or choose a
 * .patch or .diff file, and apply it. The file is read in the app, so no path
 * goes to the backend; its text is applied like a pasted patch.
 */
export function PatchDialog({ busy, onMutate, onClose }: Props) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const looksLikePatch = /(^|\n)diff --git /.test(text);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileError('');
    if (file.size > PATCH_LIMIT) {
      setFileError(`${file.name} is over 5 MB. Apply it with git apply in a terminal.`);
      return;
    }
    try {
      setText(await file.text());
      setFileName(file.name);
    } catch {
      setFileError(`Could not read ${file.name}.`);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!looksLikePatch) return;
    if (await onMutate({ action: 'patch_apply', value: text })) onClose();
  }

  return (
    <Modal
      title="Apply patch"
      className="patch-dialog"
      initialFocus="#patch-text"
      onClose={onClose}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="reword-fields">
          <div className="patch-source">
            <label htmlFor="patch-text">Patch</label>
            {fileName && <small>From {fileName}</small>}
            <button type="button" onClick={() => picker.current?.click()}>
              Choose file…
            </button>
            <input
              ref={picker}
              type="file"
              accept=".patch,.diff,text/x-diff,text/x-patch,text/plain"
              aria-label="Patch file"
              hidden
              onChange={(event) => void choose(event)}
            />
          </div>
          <textarea
            id="patch-text"
            rows={14}
            spellCheck={false}
            placeholder="Paste a patch, or choose a .patch or .diff file"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setFileName('');
            }}
          />
          {fileError && <p role="alert">{fileError}</p>}
          {text.trim() && !looksLikePatch && (
            <p role="alert">This does not look like a Git patch: it has no diff --git lines.</p>
          )}
          <p>
            The changes are applied to your working files, ready to review and commit. If any part
            does not apply, nothing is changed.
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !looksLikePatch}>
            {busy && <Spinner />}
            {busy ? 'Applying…' : 'Apply patch'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
