import { ChoicePicker } from './ChoicePicker';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Commit, Mutation } from '../types';
import { Modal } from './Modal';
import { PushedWarning } from './RewordDialog';
import { MOTION_SLOW, play } from '../motion';
import { planProblem, type RewriteAction } from '../workflows';
import { Spinner } from './Spinner';

type Step = RewriteAction;
interface Row {
  commit: Commit;
  action: Step;
}

const ACTIONS: { value: Step; label: string }[] = [
  { value: 'pick', label: 'Keep' },
  { value: 'squash', label: 'Squash into above' },
  { value: 'fixup', label: 'Fixup into above' },
  { value: 'drop', label: 'Drop' },
];

interface Props {
  /** The commits to rewrite, oldest first, along the first-parent line. */
  commits: Commit[];
  branch: string;
  /** How many of the commits a remote branch already has. */
  pushed?: number;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onClose: () => void;
}

/**
 * Interactive rebase: keep, squash, fixup or drop each commit and reorder
 * them. The list runs oldest first, like Git's own todo list.
 */
export function RewriteDialog({ commits, branch, pushed = 0, busy, onMutate, onClose }: Props) {
  const [confirmed, setConfirmed] = useState(false);
  // Across a merge Git keeps the order; merges themselves are always kept.
  const hasMerges = commits.some((commit) => commit.parents.length > 1);
  const [rows, setRows] = useState<Row[]>(() =>
    commits.map((commit) => ({ commit, action: 'pick' })),
  );
  const problem = planProblem(rows);
  const changed = rows.some((row, i) => row.action !== 'pick' || row.commit !== commits[i]);

  // Rows slide from where they were, even part-way through an earlier move.
  const list = useRef<HTMLOListElement>(null);
  const tops = useRef<Map<Element, number> | null>(null);
  useLayoutEffect(() => {
    const before = tops.current;
    tops.current = null;
    if (!before || !list.current) return;
    for (const row of list.current.querySelectorAll('li')) {
      row.getAnimations().forEach((animation) => animation.cancel());
      const shift = (before.get(row) ?? 0) - row.getBoundingClientRect().top;
      if (before.has(row) && shift)
        play(row, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }], MOTION_SLOW);
    }
  }, [rows]);

  function move(index: number, by: number) {
    tops.current = new Map(
      [...list.current!.children].map((row) => [row, row.getBoundingClientRect().top]),
    );
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row);
      return next;
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || !changed || (pushed > 0 && !confirmed)) return;
    const done = await onMutate({
      action: 'rebase_interactive',
      ...(pushed > 0 ? { force: true } : {}),
      base: commits[0].parents[0],
      plan: rows.map((row) => ({ action: row.action, oid: row.commit.oid })),
    });
    if (done) onClose();
  }

  return (
    <Modal title={`Rewrite commits on ${branch}`} className="rewrite-dialog" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <p className="rewrite-help">
          Oldest first. Squash keeps both messages; fixup keeps only the message above. Your commits
          get new IDs; if a step conflicts, resolve it and continue, or abort to undo everything.
          {hasMerges &&
            ' Merge commits are kept with what they merged, so commits keep their order here.'}
        </p>
        <ol ref={list} className="rewrite-list" aria-label="Commits to rewrite">
          {rows.map((row, index) => (
            <li key={row.commit.oid} className={row.action === 'drop' ? 'dropped' : ''}>
              <ChoicePicker
                label={`Action for ${row.commit.subject}`}
                value={row.action}
                disabled={row.commit.parents.length > 1}
                choices={ACTIONS}
                onChange={(value) =>
                  setRows((current) =>
                    current.map((item, i) =>
                      i === index ? { ...item, action: value as Step } : item,
                    ),
                  )
                }
              />
              <code>{row.commit.oid.slice(0, 7)}</code>
              <span className="rewrite-subject">{row.commit.subject}</span>
              <button
                type="button"
                aria-label={`Move ${row.commit.subject} up`}
                disabled={hasMerges || index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp size={13} />
              </button>
              <button
                type="button"
                aria-label={`Move ${row.commit.subject} down`}
                disabled={hasMerges || index === rows.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown size={13} />
              </button>
            </li>
          ))}
        </ol>
        {pushed > 0 && (
          <PushedWarning confirmed={confirmed} onConfirm={setConfirmed} count={pushed} />
        )}
        {problem && (
          <p className="pr-blocker" role="alert">
            {problem}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || !!problem || !changed || (pushed > 0 && !confirmed)}
          >
            {busy && <Spinner />}
            {busy ? 'Rewriting…' : 'Rewrite commits'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
