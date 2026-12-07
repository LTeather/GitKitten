import { ChoicePicker } from './ChoicePicker';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { errorMessage } from '../types';
import { displayPath } from '../paths';
import { Modal } from './Modal';
import { inSandbox } from '../sandbox/flag';
import { Spinner } from './Spinner';

export interface Workspace {
  name: string;
  paths: string[];
}
interface Layout {
  workspaces: Workspace[];
}
const key = 'gitkitten.projects';
function load(): Layout {
  try {
    const data = inSandbox() ? null : JSON.parse(localStorage.getItem(key) || 'null');
    if (data && Array.isArray(data.workspaces))
      return {
        workspaces: data.workspaces
          .filter(
            (v: Workspace) =>
              v &&
              typeof v.name === 'string' &&
              Array.isArray(v.paths) &&
              v.paths.every((p) => typeof p === 'string'),
          )
          .slice(0, 30),
      };
  } catch {
    /* Use an empty layout. */
  }
  return { workspaces: [] };
}
export const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

/** Saved workspaces: named groups of repositories, kept between sessions. */
export function useWorkspaces() {
  const [layout, setLayout] = useState(load);
  useEffect(() => {
    if (!inSandbox())
      try {
        localStorage.setItem(key, JSON.stringify(layout));
      } catch {
        /* Keep this session usable. */
      }
  }, [layout]);
  return [layout, setLayout] as const;
}

/** Create workspaces, choose their repositories and fetch them together. */
export function WorkspaceDialog({
  path,
  busy,
  recent,
  layout,
  setLayout,
  onOpen,
  onError,
  onRefresh,
  onClose,
}: {
  path: string;
  busy: boolean;
  recent: string[];
  layout: Layout;
  setLayout: (layout: Layout) => void;
  onOpen: (path: string) => Promise<void>;
  onError: (message: string) => void;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [workspace, setWorkspace] = useState(
    () => layout.workspaces.find((item) => item.paths.includes(path))?.name ?? '',
  );
  const [fetching, setFetching] = useState(false);
  const fetchingRef = useRef(false);
  const selected = layout.workspaces.find((item) => item.name === workspace);
  const locked = busy || fetching;
  async function fetchWorkspace() {
    if (!selected || fetchingRef.current) return;
    fetchingRef.current = true;
    setFetching(true);
    try {
      for (const root of selected.paths) {
        try {
          await api.mutate(root, { action: 'fetch' });
        } catch (error) {
          onError(`${nameOf(root)}: ${errorMessage(error)}`);
        }
      }
      await onRefresh();
    } finally {
      fetchingRef.current = false;
      setFetching(false);
    }
  }
  return (
    <Modal
      title="Repository workspaces"
      onClose={() => {
        if (!fetching) onClose();
      }}
      className="linked-dialog workspace-dialog"
    >
      <div className="linked-body">
        <p>Group related repositories and fetch their remotes together.</p>
        <form
          className="input-row"
          onSubmit={(event) => {
            event.preventDefault();
            const value = name.trim();
            if (!value || layout.workspaces.some((item) => item.name === value)) return;
            setLayout({
              ...layout,
              workspaces: [...layout.workspaces, { name: value, paths: path ? [path] : [] }],
            });
            setWorkspace(value);
            setName('');
          }}
        >
          <input
            aria-label="New workspace name"
            placeholder="New workspace name"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
          <button
            className="primary"
            disabled={
              locked || !name.trim() || layout.workspaces.some((item) => item.name === name.trim())
            }
          >
            Create workspace
          </button>
        </form>
        <label>
          Workspace
          <ChoicePicker
            label="Workspace"
            value={workspace}
            onChange={setWorkspace}
            choices={[
              { value: '', label: 'Choose a workspace' },
              ...layout.workspaces.map((item) => ({ value: item.name, label: item.name })),
            ]}
          />
        </label>
        {selected && (
          <>
            <ul className="linked-list" aria-label="Workspace repositories">
              {selected.paths.map((root) => (
                <li key={root}>
                  <span data-tooltip={displayPath(root)}>{displayPath(root)}</span>
                  <div className="button-row">
                    <button
                      disabled={locked}
                      onClick={() => {
                        void onOpen(root);
                        onClose();
                      }}
                    >
                      Open
                    </button>
                    <button
                      className="danger-text"
                      disabled={locked}
                      aria-label={`Remove ${nameOf(root)} from workspace`}
                      onClick={() =>
                        setLayout({
                          ...layout,
                          workspaces: layout.workspaces.map((item) =>
                            item === selected
                              ? { ...item, paths: item.paths.filter((p) => p !== root) }
                              : item,
                          ),
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <label>
              Add repository
              <ChoicePicker
                label="Add repository to workspace"
                value=""
                disabled={locked}
                choices={[
                  { value: '', label: 'Choose a recent repository' },
                  ...recent
                    .filter((root) => !selected.paths.includes(root))
                    .map((root) => ({ value: root, label: root })),
                ]}
                onChange={(root) => {
                  if (root)
                    setLayout({
                      ...layout,
                      workspaces: layout.workspaces.map((item) =>
                        item === selected ? { ...item, paths: [...item.paths, root] } : item,
                      ),
                    });
                }}
              />
            </label>
            <div className="button-row">
              <button
                className="primary"
                disabled={locked || !selected.paths.length}
                onClick={() => void fetchWorkspace()}
              >
                {fetching && <Spinner />}
                {fetching ? 'Fetching workspace…' : 'Fetch workspace'}
              </button>
              <button
                className="danger-text"
                disabled={locked}
                onClick={() => {
                  setLayout({
                    ...layout,
                    workspaces: layout.workspaces.filter((item) => item !== selected),
                  });
                  setWorkspace('');
                }}
              >
                Delete workspace
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
