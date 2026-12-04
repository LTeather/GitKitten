import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, desktop } from '../api';
import { errorMessage } from '../types';
import { Modal } from './Modal';

interface Prompt {
  id: string;
  prompt: string;
}

/** Independent from operation dialogs so clone/push can wait for credentials. */
export function CredentialPrompt({ onError }: { onError: (message: string) => void }) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    const unlisten = listen<Prompt>('credential-request', (event) => {
      setValue('');
      setPrompt(event.payload);
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (!prompt) return;
    const timeout = setTimeout(() => {
      setPrompt(null);
      setValue('');
      onError('Credential request timed out. Retry the Git operation.');
    }, 180_000);
    return () => clearTimeout(timeout);
  }, [prompt, onError]);

  async function answer(value: string | null) {
    if (!prompt || busy) return;
    setBusy(true);
    try {
      await api.credentialAnswer(prompt.id, value);
      setPrompt(null);
      setValue('');
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (!prompt) return null;
  return (
    <Modal title="Git needs a credential" onClose={() => void answer(null)}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void answer(value);
        }}
      >
        <label className="dialog-field">
          {prompt.prompt}
          <input
            autoFocus
            autoComplete="off"
            type={/username/i.test(prompt.prompt) ? 'text' : 'password'}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={() => void answer(null)}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Submit credential
          </button>
        </div>
      </form>
    </Modal>
  );
}
