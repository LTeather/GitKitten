import { FileDiff, GitBranch, Keyboard, FolderGit2, Info, PanelLeft } from 'lucide-react';
import { shortcutKeys, shortcuts } from '../shortcuts';
import { Modal } from './Modal';

const groups = [
  { title: 'Repository', icon: FolderGit2, actions: ['palette', 'open', 'refresh', 'find'] },
  { title: 'Branches & sync', icon: GitBranch, actions: ['branch', 'newBranch', 'push', 'pull'] },
  {
    title: 'Changes & diffs',
    icon: FileDiff,
    actions: ['nextChange', 'previousChange', 'nextFile', 'previousFile', 'back', 'forward'],
  },
  {
    title: 'Panels',
    icon: PanelLeft,
    actions: ['changes', 'history', 'branches', 'pulls', 'issues', 'actions', 'releases'],
  },
  { title: 'Actions & help', icon: Keyboard, actions: ['commit', 'undo', 'help'] },
] as const;

export function KeyboardShortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} className="shortcuts-dialog">
      <div className="shortcuts-body">
        {groups.map(({ title, icon: Icon, actions }) => (
          <section className="shortcut-group" key={title} aria-label={title}>
            <h3>
              <Icon size={15} aria-hidden="true" />
              {title}
            </h3>
            <dl className="keyboard-shortcuts">
              {actions.map((action) => {
                const keys = shortcutKeys(action);
                return (
                  <div key={action}>
                    <dt>{shortcuts[action].label}</dt>
                    <dd aria-label={keys.join('+')}>
                      {keys.map((key, index) => (
                        <span className="shortcut-key" key={key}>
                          {index > 0 && <span className="shortcut-plus">+</span>}
                          <kbd>{key}</kbd>
                        </span>
                      ))}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
      <p className="shortcuts-note">
        <Info size={15} aria-hidden="true" />
        <span>
          Repository shortcuts require an open repository. Branch and sync actions are unavailable
          while an operation or dialog is active.
        </span>
      </p>
    </Modal>
  );
}
