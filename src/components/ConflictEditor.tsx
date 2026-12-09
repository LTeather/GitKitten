import { useEffect, useMemo, useRef, useState } from 'react';
import { useChanged } from '../hooks/useChanged';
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
import { CodeEditor } from './CodeEditor';
import { MergeSource } from './MergeSource';
import { compareMergeLines, threeWayMarks, unresolvedLineMarks } from '../mergeDiff';
import { LineCounts } from './LineCounts';
import { correspondingLine, rangeStarts, type CodeScroll } from '../mergeNavigation';
import { mergeTextRanges, type TextRange } from '../wordDiff';
import { Spinner } from './Spinner';
import { displayPath } from '../paths';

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
  const [syncScrolling, setSyncScrolling] = useState(true);
  const [wordHighlights, setWordHighlights] = useState(true);
  const [scrollTarget, setScrollTarget] = useState<{
    source: string;
    base: number;
    result?: number;
    left: number;
    revision: number;
  } | null>(null);
  const activePane = useRef<string | null>(null);
  const revision = useRef(0);
  const navigationLine = useRef(-1);
  const [navigationStatus, setNavigationStatus] = useState('');

  function reload() {
    const current = ++request.current;
    setFile(null);
    setLoadError('');
    setChoices([]);
    setManual(null);
    navigationLine.current = -1;
    setScrollTarget(null);
    setNavigationStatus('');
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
  // The last conflict was just settled, rather than another file opened.
  const ready = useChanged(
    file ? `${markersLeft} ${path}` : '',
    (before, now) => before === `true ${path}` && now === `false ${path}`,
    1100,
  );
  // Each conflict settled or reopened in this file, not another file opening.
  const ticked = useChanged(
    `${path}\0${resolved}`,
    (before, now) => before.split('\0')[0] === now.split('\0')[0],
    400,
  );
  const sourceMarks = useMemo(
    () =>
      threeWay && file?.versions
        ? threeWayMarks(file.versions.base, file.versions.current, file.versions.incoming)
        : null,
    [threeWay, file?.versions],
  );
  const resultComparison = useMemo(
    () =>
      threeWay && file?.versions?.base != null
        ? compareMergeLines(file.versions.base, result ?? '')
        : null,
    [threeWay, file?.versions?.base, result],
  );
  const resultMarks = useMemo(
    () => ({ ...resultComparison?.next, ...unresolvedLineMarks(result ?? '') }),
    [resultComparison, result],
  );
  const unresolved = useMemo(() => rangeStarts(unresolvedLineMarks(result ?? '')), [result]);
  const changes = useMemo(
    () =>
      [
        ...new Set([...(resultComparison?.edits.map((edit) => edit.start) ?? []), ...unresolved]),
      ].sort((a, b) => a - b),
    [resultComparison, unresolved],
  );
  const baseWords = useMemo(() => {
    const words: Record<number, TextRange[]> = {};
    for (const comparison of [sourceMarks?.current, sourceMarks?.incoming])
      if (comparison)
        for (const [line, ranges] of Object.entries(comparison.baseWords))
          words[Number(line)] = mergeTextRanges([...(words[Number(line)] ?? []), ...ranges]);
    return words;
  }, [sourceMarks]);
  const comparisonFor = (pane: string) =>
    pane === 'result'
      ? resultComparison
      : pane === 'base'
        ? null
        : sourceMarks?.[pane as 'current' | 'incoming'];
  function requestFor(pane: string): CodeScroll | undefined {
    if (!scrollTarget || scrollTarget.source === pane || (!syncScrolling && pane !== 'result'))
      return;
    return {
      line:
        pane === 'result' && scrollTarget.result != null
          ? scrollTarget.result
          : correspondingLine(comparisonFor(pane), scrollTarget.base),
      left: scrollTarget.left,
      revision: scrollTarget.revision,
    };
  }
  function scrolled(pane: string, line: number, left: number) {
    if (!syncScrolling || activePane.current !== pane) return;
    navigationLine.current = correspondingLine(
      resultComparison,
      correspondingLine(comparisonFor(pane), line, true),
    );
    setScrollTarget({
      source: pane,
      base: correspondingLine(comparisonFor(pane), line, true),
      left,
      revision: ++revision.current,
    });
  }
  function navigate(kind: 'change' | 'unresolved', direction: number) {
    const positions = kind === 'change' ? changes : unresolved;
    if (!positions.length) return;
    const line = navigationLine.current;
    let index =
      direction > 0
        ? positions.findIndex((position) => position > line)
        : positions.reduce((last, position, index) => (position < line ? index : last), -1);
    if (index < 0) index = direction > 0 ? 0 : positions.length - 1;
    navigationLine.current = positions[index];
    activePane.current = null;
    setScrollTarget({
      source: 'navigation',
      base: correspondingLine(resultComparison, positions[index], true),
      result: positions[index],
      left: 0,
      revision: ++revision.current,
    });
    setNavigationStatus(
      `${kind === 'change' ? 'Change' : 'Unresolved conflict'} ${index + 1} of ${positions.length}`,
    );
  }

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
      exists ? `Keep the ${name} version?` : `Delete ${displayPath(path)}?`,
      exists
        ? `Replace ${displayPath(path)} with the whole ${name} version and mark it resolved? Edits made to the file during this conflict are discarded.`
        : `The ${name} side deleted ${displayPath(path)}. Remove it and mark the conflict resolved?`,
      { action: 'conflict_take', value: side, paths: [path] },
    );
  }

  return (
    <section className="diff-viewer conflict-editor" aria-label="Conflict editor">
      <div className="diff-heading">
        <div className="conflict-file-heading">
          <div className="conflict-file-topline">
            <strong className="conflict-file-name">{displayPath(path)}</strong>
          </div>
          <span>
            {!file ? (
              'Loading conflict…'
            ) : segments && manual === null ? (
              <>
                <b className={`conflict-count${ticked ? ' ticked' : ''}`} key={resolved}>
                  {resolved}
                </b>{' '}
                of {total} conflicts resolved
              </>
            ) : manual !== null ? (
              'Editing by hand'
            ) : (
              'Choose a whole version'
            )}
          </span>
        </div>
        {threeWay && file?.versions && (
          <div className="merge-legend" aria-label="Diff highlight legend">
            <span className="merge-line-added">+ Added</span>
            <span className="merge-line-modified">~ Modified</span>
            <span className="merge-line-removed">− Removed from base</span>
            <span className="merge-line-conflict">! Overlap / unresolved</span>
          </div>
        )}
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
          <div className="empty-state loading-message">Loading conflict…</div>
        ) : threeWay && file.versions ? (
          <div
            className="merge-comparison"
            onWheelCapture={(event) => {
              activePane.current =
                (event.target as Element).closest<HTMLElement>('[data-merge-pane]')?.dataset
                  .mergePane ?? null;
            }}
            onPointerDownCapture={(event) => {
              activePane.current =
                (event.target as Element).closest<HTMLElement>('[data-merge-pane]')?.dataset
                  .mergePane ?? null;
            }}
            onKeyDownCapture={(event) => {
              activePane.current =
                (event.target as Element).closest<HTMLElement>('[data-merge-pane]')?.dataset
                  .mergePane ?? null;
            }}
          >
            <div className="merge-navigation" role="group" aria-label="Merge navigation">
              <div className="button-row">
                <button disabled={!changes.length} onClick={() => navigate('change', -1)}>
                  Previous change
                </button>
                <button disabled={!changes.length} onClick={() => navigate('change', 1)}>
                  Next change
                </button>
                <button disabled={!unresolved.length} onClick={() => navigate('unresolved', -1)}>
                  Previous unresolved
                </button>
                <button disabled={!unresolved.length} onClick={() => navigate('unresolved', 1)}>
                  Next unresolved
                </button>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={syncScrolling}
                  onChange={(event) => setSyncScrolling(event.target.checked)}
                />
                Sync scrolling
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={wordHighlights}
                  onChange={(event) => setWordHighlights(event.target.checked)}
                />
                Word highlights
              </label>
              <span role="status" aria-live="polite">
                {navigationStatus}
              </span>
            </div>
            <div className="merge-sources">
              {(['base', 'current', 'incoming'] as const).map((side) => (
                <section key={side} aria-label={`${side} version`} data-merge-pane={side}>
                  <h3>{side === 'base' ? 'Base' : side === 'current' ? 'Current' : 'Incoming'}</h3>
                  <MergeSource
                    path={path}
                    text={file.versions?.[side] ?? null}
                    comparison={side === 'base' ? undefined : sourceMarks?.[side]}
                    lineMarks={side === 'base' ? sourceMarks?.base : sourceMarks?.[side]?.next}
                    wordMarks={
                      wordHighlights
                        ? side === 'base'
                          ? baseWords
                          : sourceMarks?.[side]?.nextWords
                        : undefined
                    }
                    scrollRequest={requestFor(side)}
                    onSourceScroll={(line, left) => scrolled(side, line, left)}
                  />
                </section>
              ))}
            </div>
            <div className="merge-result-heading">
              <label htmlFor="merge-result">Resolved result</label>
              {resultComparison && (
                <LineCounts
                  additions={resultComparison.additions}
                  deletions={resultComparison.deletions}
                />
              )}
            </div>
            {(resultComparison?.coarse ||
              sourceMarks?.current?.coarse ||
              sourceMarks?.incoming?.coarse) && (
              <p className="merge-range-note">
                Large comparisons highlight changed ranges; unchanged lines inside those ranges may
                also be tinted.
              </p>
            )}
            <CodeEditor
              id="merge-result"
              path={path}
              label={`Resolved contents of ${displayPath(path)}`}
              value={result ?? ''}
              disabled={disabled}
              lineMarks={resultMarks}
              wordMarks={wordHighlights ? resultComparison?.nextWords : undefined}
              pane="result"
              scrollRequest={requestFor('result')}
              onSourceScroll={(line, left) => scrolled('result', line, left)}
              onChange={setManual}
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
            <CodeEditor
              path={path}
              label={`Resolved contents of ${displayPath(path)}`}
              value={manual}
              disabled={disabled}
              lineMarks={resultMarks}
              onChange={setManual}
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
              className={`primary${ready ? ' just-ready' : ''}`}
              disabled={disabled || markersLeft}
              data-tooltip={markersLeft ? 'Resolve every conflict first' : undefined}
              onClick={() => void save()}
            >
              <GitMerge size={14} />
              {saving && <Spinner />}
              {saving ? 'Saving…' : 'Save and mark resolved'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
