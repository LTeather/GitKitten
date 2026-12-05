import {
  Check,
  CircleAlert,
  FolderGit2,
  History,
  LoaderCircle,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { clearActivity, useActivity } from '../activity';
import { Modal } from './Modal';

const states = {
  running: { label: 'Running', icon: LoaderCircle },
  success: { label: 'Success', icon: Check },
  failure: { label: 'Failed', icon: CircleAlert },
};

export function ActivityDialog({ onClose }: { onClose: () => void }) {
  const entries = useActivity();
  return (
    <Modal title="Activity log" onClose={onClose} className="activity-dialog">
      <div className="activity-body">
        <div className="activity-toolbar">
          <div>
            <h3>
              Recent operations <span className="activity-count">{entries.length}</span>
            </h3>
            <p>A local history of your Git activity.</p>
          </div>
          <button className="danger-text" disabled={!entries.length} onClick={clearActivity}>
            <Trash2 size={14} aria-hidden="true" />
            Clear activity
          </button>
        </div>
        <ol className="activity-list" aria-label="Git operations">
          {entries.map((entry) => {
            const { label, icon: Icon } = states[entry.state];
            const repository =
              entry.path.replaceAll('\\', '/').replace(/\/+$/, '').split('/').pop() || entry.path;
            return (
              <li key={entry.id}>
                <span className={`activity-icon ${entry.state}`}>
                  <Icon size={17} aria-hidden="true" />
                </span>
                <div className="activity-content">
                  <div className="activity-entry-heading">
                    <strong>{entry.action}</strong>
                    <span className={`activity-state ${entry.state}`}>{label}</span>
                    <time dateTime={entry.at} title={new Date(entry.at).toLocaleString()}>
                      {new Date(entry.at).toLocaleString()}
                    </time>
                  </div>
                  <span className="activity-repository" title={entry.path}>
                    <FolderGit2 size={14} aria-hidden="true" />
                    <strong>{repository}</strong>
                    <span>{entry.path}</span>
                  </span>
                  {entry.message && (
                    <details>
                      <summary>Output</summary>
                      <pre>{entry.message}</pre>
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {!entries.length && (
          <div className="activity-empty">
            <History size={28} aria-hidden="true" />
            <strong>No operations recorded yet.</strong>
            <p>Your Git operations will appear here as you work.</p>
          </div>
        )}
      </div>
      <p className="activity-note">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>History stays on this device. Detailed output is kept for this session only.</span>
      </p>
    </Modal>
  );
}
