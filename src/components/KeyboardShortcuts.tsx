import { shortcuts } from '../shortcuts';
import { Modal } from './Modal';

export function KeyboardShortcuts({ onClose }: { onClose: () => void }) {
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <dl className="keyboard-shortcuts">
        {Object.entries(shortcuts).map(([action, shortcut]) => (
          <div key={action}>
            <dt>{shortcut.label}</dt>
            <dd>
              <kbd>
                {modifier}+{shortcut.keys}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
      <p className="dialog-description">
        Repository shortcuts require an open repository. Branch and sync actions are unavailable
        while an operation or dialog is active.
      </p>
    </Modal>
  );
}
