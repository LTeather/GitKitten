import { clearActivity, useActivity } from '../activity';
import { Modal } from './Modal';

export function ActivityDialog({ onClose }: { onClose: () => void }) {
  const entries = useActivity();
  return (
    <Modal title="Activity log" onClose={onClose} className="activity-dialog">
      <div className="linked-body">
        <p>
          Recent Git operations. Detailed output is kept for this session; operation history stays
          on this device.
        </p>
        <button className="danger-text" disabled={!entries.length} onClick={clearActivity}>
          Clear activity
        </button>
        <ol className="activity-list" aria-label="Git operations">
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>
                {entry.action} · {entry.state}
              </strong>
              <small>
                {new Date(entry.at).toLocaleString()} · {entry.path}
              </small>
              {entry.message && (
                <details>
                  <summary>Output</summary>
                  <pre>{entry.message}</pre>
                </details>
              )}
            </li>
          ))}
        </ol>
        {!entries.length && <p>No operations recorded yet.</p>}
      </div>
    </Modal>
  );
}
