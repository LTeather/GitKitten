import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, desktop } from '../api';
import { errorMessage } from '../types';
import { Modal } from './Modal';
import { useToast } from './Toasts';

const names: Record<string, string> = {
  commit_selected: 'commit',
  commit_fixup: 'commit',
  push_force_lease: 'force push',
  pull_ff_only: 'pull',
  rebase_interactive: 'rebase',
  create: 'new repository',
};

/** Asks what to do when the app is closed while Git is still working. */
export function QuitDialog({ onError }: { onError: (message: string) => void }) {
  const [running, setRunning] = useState<string[] | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (!desktop) return;
    const listeners = [
      listen<string[]>('quit-blocked', ({ payload }) => setRunning(payload)),
      listen('work-finished', () => setRunning(null)),
    ];
    return () => listeners.forEach((item) => void item.then((stop) => stop()));
  }, []);
  if (!running) return null;
  const answer = (when: 'now' | 'finished' | 'stay') => {
    setRunning(null);
    void api.quit(when).catch((error) => onError(errorMessage(error)));
    if (when === 'finished') toast.info('GitKitten will close when Git is done.');
  };
  const work = [...new Set(running.map((item) => names[item] ?? item.replaceAll('_', ' ')))];
  return (
    <Modal title="Git is still working" onClose={() => answer('stay')}>
      <p className="dialog-description">
        Closing now would interrupt the {work.join(' and ')}, which could leave it half done.
      </p>
      <div className="modal-actions">
        <button className="danger" onClick={() => answer('now')}>
          Close anyway
        </button>
        <button onClick={() => answer('stay')}>Keep open</button>
        <button className="primary" autoFocus onClick={() => answer('finished')}>
          Close when finished
        </button>
      </div>
    </Modal>
  );
}
