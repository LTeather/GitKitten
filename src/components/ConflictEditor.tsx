import { useEffect, useMemo, useRef, useState } from 'react';
import { GitMerge, PencilLine, RefreshCw, X } from 'lucide-react';
import {
  applyChoices,
  conflictCount,
  hasMarkers,
  parseConflicts,
  type Choice,
  type ConflictBlock,
} from '../conflicts';
import { errorMessage, type ConflictFile, type Mutation } from '../types';

interface Props {
  path: string;
  busy: boolean;
  load: () => Promise<ConflictFile>;
  onMutate: (request: Mutation) => Promise<boolean>;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onClose: () => void;
}

const CONTEXT = 3;

/** Collapse long unchanged stretches between conflicts to a few lines each side. */
function Context({ text }: { text: string }) {
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length <= CONTEXT * 2 + 1)
    return <pre className="conflict-context">{lines.join('\n')}</pre>;
  return (
    <pre className="conflict-context">
      {lines.slice(0, CONTEXT).join('\n')}
      <span className="conflict-skipped">
        {'\n'}… {lines.length - CONTEXT * 2} unchanged lines …{'\n'}
      </span>
      {lines.slice(-CONTEXT).join('\n')}
    </pre>
  );
}

export function ConflictEditor({ path, busy, load, onMutate, onConfirm, onClose }: Props) {
  const [file, setFile] = useState<ConflictFile | null>(null);
  const [loadError, setLoadError] = useState('');
  const [choices, setChoices] = useState<(Choice | undefined)[]>([]);
  const [manual, setManual] = useState<string | null>(null);
  const [threeWay, setThreeWay] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  function reload() {
    const current = ++request.current;
    setFile(null);
    setLoadError('');
    setChoices([]);
    setManual(null);
    load()
      .then((next) => {
        if (current !== request.current) return;
        setFile(next);
        // Markers that cannot be parsed can only be fixed by hand.
        if (next.text != null && !parseConflicts(next.text)) setManual(next.text);
      })
      .catch((error) => current === request.current && setLoadError(errorMessage(error)));
  }
  // Reload only when a different file is opened; `load` is recreated every render.
  useEffect(reload, [path]);

  const segments = useMemo(() => (file?.text != null ? parseConflicts(file.text) : null), [file]);
  const total = segments ? conflictCount(segments) : 0;
  const resolved = choices.filter(Boolean).length;
  const blocks = segments?.filter((s): s is ConflictBlock => s.kind === 'conflict') ?? [];
  const oursLabel = blocks[0]?.oursLabel || 'HEAD';
  const theirsLabel = blocks[0]?.theirsLabel || 'incoming';
  const editable = file?.text != null;
  const result = manual ?? (segments ? applyChoices(segments, choices) : null);
  const markersLeft = manual !== null ? hasMarkers(manual) : !segments || resolved < total;
  const disabled = busy || saving;

  async function save() {
    if (file?.text == null || result === null || markersLeft) return;
    setSaving(true);
    try {
      const done = await onMutate({
        action: 'conflict_resolve',
        paths: [path],
        value: result,
        expected: file.text,
      });
      if (done) onClose();
    } finally {
      setSaving(false);
    }
  }

  function take(side: 'ours' | 'theirs') {
    const exists = side === 'ours' ? file?.ours : file?.theirs;
    const name = side === 'ours' ? 'current' : 'incoming';
    onConfirm(
      exists ? `Keep the ${name} version?` : `Delete ${path}?`,
      exists
        ? `Replace ${path} with the whole ${name} version and mark it resolved? Edits made to the file during this conflict are discarded.`
        : `The ${name} side deleted ${path}. Remove it and mark the conflict resolved?`,
      { action: 'conflict_take', value: side, paths: [path] },
    );
  }

  return (
    <section className="diff-viewer conflict-editor" aria-label="Conflict editor">
      <div className="diff-heading">
        <div>
          <strong>{path}</strong>
          <span>
            {!file
              ? 'Loading conflict…'
              : segments && manual === null
                ? `${resolved} of ${total} conflicts resolved`
                : manual !== null
                  ? 'Editing by hand'
                  : 'Choose a whole version'}
          </span>
        </div>
        {editable && segments && (
          <button
            aria-pressed={manual !== null}
            data-tooltip={
              manual === null
                ? 'Edit the file by hand, starting from your choices'
                : 'Discard hand edits and return to conflict choices'
            }
            disabled={disabled}
            onClick={() => setManual(manual === null ? result : null)}
          >
            <PencilLine size={15} />
            {manual === null ? 'Edit by hand' : 'Back to choices'}
          </button>
        )}
        {editable && file?.versions && (
          <button aria-pressed={threeWay} onClick={() => setThreeWay(!threeWay)}>
            {threeWay ? 'Conflict choices' : 'Three-way view'}
          </button>
        )}
        <button
          data-tooltip="Reload from disk"
          aria-label="Reload from disk"
          disabled={disabled}
          onClick={reload}
        >
          <RefreshCw size={15} />
        </button>
        <button aria-label="Close conflict editor" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="diff-content conflict-body">
        {loadError ? (
          <div className="empty-state">{loadError}</div>
        ) : !file ? (
          <div className="empty-state">Loading conflict…</div>
        ) : threeWay && file.versions ? (
          <div className="merge-comparison">
            <div className="merge-sources">
              {(['base', 'current', 'incoming'] as const).map((side) => (
                <section key={side} aria-label={`${side} version`}>
                  <h3>{side === 'base' ? 'Base' : side === 'current' ? 'Current' : 'Incoming'}</h3>
                  <pre>{file.versions?.[side] ?? '(absent, binary or over the preview limit)'}</pre>
                </section>
              ))}
            </div>
            <label htmlFor="merge-result">Resolved result</label>
            <textarea
              id="merge-result"
              className="conflict-manual"
              aria-label={`Resolved contents of ${path}`}
              value={result ?? ''}
              spellCheck={false}
              disabled={disabled}
              onChange={(event) => setManual(event.target.value)}
            />
            {markersLeft && (
              <p>
                Remove all conflict markers before saving. Conflict choices are available in the
                other view.
              </p>
            )}
          </div>
        ) : manual !== null ? (
          <>
            {!segments && (
              <div className="notice">
                The conflict markers in this file could not be read automatically. Edit it by hand.
              </div>
            )}
            <textarea
              className="conflict-manual"
              aria-label={`Resolved contents of ${path}`}
              spellCheck={false}
              value={manual}
              disabled={disabled}
              onChange={(event) => setManual(event.target.value)}
            />
          </>
        ) : segments ? (
          segments.map((segment, i) => {
            if (segment.kind === 'text') return <Context key={i} text={segment.text} />;
            const index = segments.slice(0, i).filter((s) => s.kind === 'conflict').length;
            const choice = choices[index];
            const pick = (next: Choice) =>
              setChoices((current) => {
                const copy = [...current];
                copy[index] = copy[index] === next ? undefined : next;
                return copy;
              });
            const option = (value: Choice, text: string) => (
              <button
                aria-pressed={choice === value}
                disabled={disabled}
                onClick={() => pick(value)}
              >
                {text}
              </button>
            );
            return (
              <div
                className={`conflict-block ${choice ? 'resolved' : ''}`}
                key={i}
                role="group"
                aria-label={`Conflict ${index + 1} of ${total}`}
              >
                <div className="conflict-block-heading">
                  <strong>
                    Conflict {index + 1} of {total}
                  </strong>
                  <div className="button-row">
                    {option('ours', 'Use current')}
                    {option('theirs', 'Use incoming')}
                    {option('both', 'Use both')}
                  </div>
                </div>
                <div className="conflict-sides">
                  <div
                    className={`conflict-side ours ${choice === 'ours' || choice === 'both' ? 'chosen' : choice ? 'dropped' : ''}`}
                  >
                    <span>Current · {segment.oursLabel || 'HEAD'}</span>
                    <pre>{segment.ours || '(empty)'}</pre>
                  </div>
                  <div
                    className={`conflict-side theirs ${choice === 'theirs' || choice === 'both' ? 'chosen' : choice ? 'dropped' : ''}`}
                  >
                    <span>Incoming · {segment.theirsLabel || 'incoming'}</span>
                    <pre>{segment.theirs || '(empty)'}</pre>
                  </div>
                </div>
                {segment.base !== null && (
                  <details className="conflict-base">
                    <summary>Original (common ancestor)</summary>
                    <pre>{segment.base || '(empty)'}</pre>
                  </details>
                )}
              </div>
            );
          })
        ) : (
          <div className="conflict-whole">
            <p>
              {file.binary
                ? 'This is a binary file, so it cannot be edited here.'
                : file.tooLarge
                  ? 'This file is over the 2 MB editing limit.'
                  : !file.ours
                    ? 'The current side deleted this file; the incoming side changed it.'
                    : !file.theirs
                      ? 'The incoming side deleted this file; the current side changed it.'
                      : 'This file is missing from the working tree.'}{' '}
              Keep one whole version, or use an external merge tool.
            </p>
          </div>
        )}
      </div>
      {file && (
        <div className="conflict-footer">
          <div className="button-row">
            <button disabled={disabled} onClick={() => take('ours')}>
              {file.ours ? `Keep current file (${oursLabel})` : 'Accept deletion (current)'}
            </button>
            <button disabled={disabled} onClick={() => take('theirs')}>
              {file.theirs ? `Keep incoming file (${theirsLabel})` : 'Accept deletion (incoming)'}
            </button>
          </div>
          {editable && (
            <button
              className="primary"
              disabled={disabled || markersLeft}
              data-tooltip={markersLeft ? 'Resolve every conflict first' : undefined}
              onClick={() => void save()}
            >
              <GitMerge size={14} />
              {saving ? 'Saving…' : 'Save and mark resolved'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
