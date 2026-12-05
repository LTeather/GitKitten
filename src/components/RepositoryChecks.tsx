import { useEffect, useState } from 'react';
import { GitCompareArrows, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import {
  errorMessage,
  shortRef,
  type BranchPolicy,
  type MergePreflight,
  type Snapshot,
} from '../types';
import { policyLabels } from '../branchPolicy';
import { ChoicePicker } from './ChoicePicker';

export function RepositoryChecks({
  snapshot,
  policy,
  busy,
  onBranch,
  onCompare,
}: {
  snapshot: Snapshot;
  policy: BranchPolicy | null;
  busy: boolean;
  onBranch: () => void;
  onCompare: (target: string) => void;
}) {
  const candidates = snapshot.references.filter(
    (ref) =>
      (ref.name.startsWith('refs/heads/') || ref.name.startsWith('refs/remotes/')) &&
      !ref.current &&
      !ref.name.endsWith('/HEAD'),
  );
  const storageKey = `gitkitten.mergeTarget:${snapshot.root}`;
  const fallback =
    candidates.find((ref) => ref.name === `refs/remotes/origin/${snapshot.defaultBranch}`)?.name ??
    candidates.find((ref) => ref.name === `refs/heads/${snapshot.defaultBranch}`)?.name ??
    '';
  const [chosen, setChosen] = useState(() => localStorage.getItem(storageKey));
  const target =
    chosen === '' ? '' : candidates.some((ref) => ref.name === chosen) ? chosen! : fallback;
  const head = snapshot.references.find((ref) => ref.current)?.oid;
  const tip = candidates.find((ref) => ref.name === target)?.oid;
  const [refresh, setRefresh] = useState(0);
  const key = JSON.stringify([snapshot.root, head, target, tip, refresh]);
  const [result, setResult] = useState<{
    key: string;
    value?: MergePreflight;
    error?: string;
  } | null>(null);
  useEffect(() => {
    if (!head || !tip || !target || busy || snapshot.operation) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void api
        .mergePreflight(snapshot.root, target)
        .then((value) => {
          if (current && value.head === head && value.target === tip) setResult({ key, value });
        })
        .catch((error) => {
          if (current) setResult({ key, error: errorMessage(error) });
        });
    }, 350);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [key, busy, snapshot.operation]);
  const shown = result?.key === key ? result : null;
  const message = !target
    ? 'Preview off'
    : snapshot.operation
      ? 'Finish the current operation'
      : busy
        ? 'Waiting for Git'
        : shown?.error
          ? 'Preview unavailable'
          : !shown?.value
            ? 'Checking merge…'
            : shown.value.clean
              ? 'No merge conflicts'
              : `${shown.value.count} conflicting ${shown.value.count === 1 ? 'file' : 'files'}`;
  return (
    <div className="repository-checks">
      {policy?.protected && (
        <span
          className="branch-protection"
          data-tooltip={
            policyLabels(policy).join(' · ') ||
            'GitHub reports this branch as protected. Detailed rules may require additional access.'
          }
        >
          <ShieldCheck size={14} /> Protected branch <button onClick={onBranch}>New branch</button>
        </span>
      )}
      <GitCompareArrows size={14} />
      <span>Merge preview</span>
      <ChoicePicker
        label="Merge preview target"
        value={target}
        choices={[
          { value: '', label: 'Off' },
          ...candidates.map((ref) => ({ value: ref.name, label: shortRef(ref.name) })),
        ]}
        onChange={(value) => {
          setChosen(value);
          localStorage.setItem(storageKey, value);
        }}
      />
      <span
        className={shown?.value && !shown.value.clean ? 'merge-risk' : ''}
        role="status"
        data-tooltip={shown?.error}
      >
        {message}
      </span>
      {target && (
        <>
          <button
            aria-label="Refresh merge preview"
            disabled={busy || !!snapshot.operation}
            onClick={() => setRefresh((n) => n + 1)}
          >
            <RefreshCw size={13} />
          </button>
          <button onClick={() => onCompare(target)}>Compare</button>
        </>
      )}
      {shown?.value && !shown.value.clean && (
        <details>
          <summary>Files</summary>
          <div>
            {shown.value.files.map((file) => (
              <div key={file}>{file}</div>
            ))}
            {shown.value.count > shown.value.files.length && (
              <p>Showing the first {shown.value.files.length} files.</p>
            )}
          </div>
        </details>
      )}
      {target && <small>Committed tips · local edits excluded</small>}
    </div>
  );
}
