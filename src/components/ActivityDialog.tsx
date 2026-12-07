import { useState } from 'react';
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
import { DateText } from './DateText';
import { ChoicePicker } from './ChoicePicker';
import { displayPath } from '../paths';
import { Modal } from './Modal';

const states = {
  running: { label: 'Running', icon: LoaderCircle },
  success: { label: 'Success', icon: Check },
  failure: { label: 'Failed', icon: CircleAlert },
};

export function ActivityDialog({ onClose }: { onClose: () => void }) {
  const entries = useActivity();
  const [repository, setRepository] = useState('');
  const [action, setAction] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const query = search.trim().toLowerCase();
  const filtered = entries.filter(
    (entry) =>
      (!repository || entry.path === repository) &&
      (!action || entry.action === action) &&
      (!status || entry.state === status) &&
      (!query || `${entry.action} ${displayPath(entry.path)}`.toLowerCase().includes(query)),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * pageSize;
  const hasFilters = Boolean(repository || action || status || search);
  function resetFilters() {
    setRepository('');
    setAction('');
    setStatus('');
    setSearch('');
    setPage(1);
  }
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
        <div className="activity-filters" role="group" aria-label="Activity filters">
          <input
            type="search"
            aria-label="Search activity"
            placeholder="Search operations or repositories…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          <ChoicePicker
            label="Repository"
            value={repository}
            choices={[
              { value: '', label: 'All repositories' },
              ...[...new Set(entries.map((entry) => entry.path))]
                .sort()
                .map((path) => ({ value: path, label: displayPath(path) })),
            ]}
            onChange={(value) => {
              setRepository(value);
              setPage(1);
            }}
          />
          <ChoicePicker
            label="Operation"
            value={action}
            choices={[
              { value: '', label: 'All operations' },
              ...[...new Set(entries.map((entry) => entry.action))]
                .sort()
                .map((value) => ({ value, label: value })),
            ]}
            onChange={(value) => {
              setAction(value);
              setPage(1);
            }}
          />
          <ChoicePicker
            label="Status"
            value={status}
            choices={[
              { value: '', label: 'All statuses' },
              ...Object.entries(states).map(([value, state]) => ({ value, label: state.label })),
            ]}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />
          {hasFilters && <button onClick={resetFilters}>Reset filters</button>}
        </div>
        <nav className="activity-pagination" aria-label="Activity pages">
          <span role="status">
            {filtered.length ? `${start + 1}–${Math.min(start + pageSize, filtered.length)}` : '0'}{' '}
            of {filtered.length} operations
            {hasFilters && ` (${entries.length} total)`}
          </span>
          <button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>
            Previous
          </button>
          <span>
            Page {currentPage} of {pages}
          </span>
          <button disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>
            Next
          </button>
        </nav>
        <ol className="activity-list" aria-label="Git operations">
          {filtered.slice(start, start + pageSize).map((entry) => {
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
                    <DateText value={entry.at} />
                  </div>
                  <span className="activity-repository" title={displayPath(entry.path)}>
                    <FolderGit2 size={14} aria-hidden="true" />
                    <strong>{repository}</strong>
                    <span>{displayPath(entry.path)}</span>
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
        {!filtered.length && (
          <div className="activity-empty">
            <History size={28} aria-hidden="true" />
            <strong>
              {entries.length ? 'No operations match your filters.' : 'No operations recorded yet.'}
            </strong>
            <p>
              {entries.length
                ? 'Try changing or resetting the filters.'
                : 'Your Git operations will appear here as you work.'}
            </p>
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
