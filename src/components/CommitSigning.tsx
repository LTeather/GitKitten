import { ChoicePicker } from './ChoicePicker';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorMessage, type Signing } from '../types';
import { SettingsSection } from './SettingsSection';
import { ShieldCheck } from 'lucide-react';

const FORMATS: { id: Signing['format']; name: string; placeholder: string }[] = [
  { id: 'openpgp', name: 'GPG', placeholder: 'Key ID, such as 3AA5C34371567BD2 (optional)' },
  { id: 'ssh', name: 'SSH', placeholder: 'Public key file, such as ~/.ssh/id_ed25519.pub' },
  { id: 'x509', name: 'X.509 (S/MIME)', placeholder: 'Certificate ID (optional)' },
];

/**
 * Commit signing in the global Git configuration, so commits made here and in
 * a terminal are signed alike. GitKitten never handles the keys themselves.
 */
export function CommitSigning({ onError }: { onError: (message: string) => void }) {
  const [saved, setSaved] = useState<Signing | null>(null);
  const [signing, setSigning] = useState<Signing>({ enabled: false, format: 'openpgp', key: '' });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    void api
      .signing()
      .then((value) => {
        setSaved(value);
        setSigning(value);
      })
      .catch((error) => onError(errorMessage(error)));
  }, [onError]);
  const format = FORMATS.find((item) => item.id === signing.format) ?? FORMATS[0];
  const changed =
    !!saved &&
    (saved.enabled !== signing.enabled ||
      saved.format !== signing.format ||
      saved.key !== signing.key.trim());
  return (
    <SettingsSection title="Commit signing" icon={<ShieldCheck size={17} aria-hidden="true" />}>
      <p>
        Sign every commit you make, here and in a terminal. This sets Git&apos;s global
        configuration; your key stays in GPG or your SSH agent.
      </p>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={signing.enabled}
          disabled={!saved}
          onChange={(event) => setSigning({ ...signing, enabled: event.target.checked })}
        />
        Sign commits
      </label>
      <div className="input-row">
        <ChoicePicker
          label="Signing format"
          value={signing.format}
          choices={FORMATS.map((item) => ({ value: item.id, label: item.name }))}
          disabled={!saved}
          onChange={(value) => setSigning({ ...signing, format: value as Signing['format'] })}
        />
        <input
          aria-label="Signing key"
          placeholder={format.placeholder}
          value={signing.key}
          disabled={!saved}
          onChange={(event) => setSigning({ ...signing, key: event.target.value })}
        />
      </div>
      <small>
        {signing.format === 'ssh'
          ? 'Add the same public key to GitHub as a signing key so commits show as Verified.'
          : 'Without a key ID, GPG uses the key matching your commit email.'}
      </small>
      <div className="settings-save">
        {status && (
          <span className="settings-status" role="status">
            {status}
          </span>
        )}
        <button
          className="primary"
          disabled={busy || !changed}
          onClick={() => {
            setBusy(true);
            setStatus('');
            const next = { ...signing, key: signing.key.trim() };
            void api
              .saveSigning(next)
              .then(() => {
                setSaved(next);
                setSigning(next);
                setStatus('Saved.');
              })
              .catch((error) => onError(errorMessage(error)))
              .finally(() => setBusy(false));
          }}
        >
          Save
        </button>
      </div>
    </SettingsSection>
  );
}
