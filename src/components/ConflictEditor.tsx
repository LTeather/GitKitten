import { useEffect, useMemo, useRef, useState } from 'react';
import { useChanged } from '../hooks/useChanged';
import { ChevronDown, ChevronUp, GitMerge, PencilLine, RefreshCw, X } from 'lucide-react';
import {
  applyChoices,
  conflictCount,
  hasMarkers,
  isSettled,
  parseConflicts,
  rememberedThreeWay,
  rememberThreeWay,
  resolvedText,
  sidesExplained,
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
  /** The operation that stopped, such as merge or rebase, to say which side is which. */
  operation?: string | null;
  /** The checked-out branch's name. */
  branch?: string;
  busy: boolean;
  load: () => Promise<ConflictFile>;
  onMutate: (request: Mutation) => Promise<boolean>;
  onConfirm: (title: string, message: string, request: Mutation) => void;
  onClose: () => void;
}

const CONTEXT = 3;

/**
 * Collapse long unchanged stretches between conflicts to a few lines each side;
 * the hidden lines can be shown. `edge` keeps only the lines nearest a conflict.
 */
function Context({ text, edge }: { text: string; edge: 'start' | 'end' | 'both' | 'none' }) {
  const [open, setOpen] = useState(false);
  const lines = text.replace(/\n$/, '').split('\n');
  const head = edge === 'start' ? 0 : CONTEXT;
  const tail = edge === 'end' ? 0 : CONTEXT;
  if (open || edge === 'none' || lines.length <= head + tail + 1)
    return <pre className="conflict-context">{lines.join('\n')}</pre>;
  const hidden = lines.length - head - tail;
  return (
    <pre className="conflict-context">
      {head > 0 && lines.slice(0, head).join('\n') + '\n'}
      <button className="conflict-skipped" onClick={() => setOpen(true)}>
        Show {hidden} unchanged line{hidden === 1 ? '' : 's'}
      </button>
      {tail > 0 && '\n' + lines.slice(-tail).join('\n')}
    </pre>
  );
}

export function ConflictEditor({
  path,
  operation,
  branch = '',
  busy,
  load,
  onMutate,
  onConfirm,
  onClose,
}: Props) {
  const [file, setFile] = useState<ConflictFile | null>(null);
  const [loadError, setLoadError] = useState('');
  const [choices, setChoices] = useState<(Choice | undefined)[]>([]);
  // Text typed for single conflicts, kept when another choice is tried.
  const [edits, setEdits] = useState<(string | undefined)[]>([]);
  const [current, setCurrent] = useState(0);
  const blockRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [manual, setManual] = useState<string | null>(null);
  // The view last used here, three-way at first; three-way needs Git's base, current and incoming versions.
  const [threeWay, setThreeWay] = useState(rememberedThreeWay);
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
    setEdits([]);
    setCurrent(0);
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
  const resolved = choices.filter((choice, index) => isSettled(choice, edits[index])).length;
  const blocks = segments?.filter((s): s is ConflictBlock => s.kind === 'conflict') ?? [];
  const oursLabel = blocks[0]?.oursLabel || 'HEAD';
  const theirsLabel = blocks[0]?.theirsLabel || 'incoming';
  const editable = file?.text != null;
  const result = manual ?? (segments ? applyChoices(segments, choices, edits) : null);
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

  /** Bring a conflict into view and focus it, so keys and readers follow. */
  function goTo(index: number) {
    if (!total) return;
    const next = (index + total) % total;
    setCurrent(next);
    const block = blockRefs.current[next];
    block?.scrollIntoView({ block: 'nearest' });
    block?.focus({ preventScroll: true });
  }
  /** Settle every conflict still open with one side, leaving chosen ones alone. */
  function takeRest(side: 'ours' | 'theirs') {
    setChoices((now) =>
      Array.from({ length: total }, (_, index) =>
        isSettled(now[index], edits[index]) ? now[index] : side,
      ),
    );
  }
  function choose(index: number, next: Choice | undefined) {
    setChoices((now) => {
      const copy = [...now];
      copy[index] = next;
      return copy;
    });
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
            ) : segments && manual === null && total === 0 ? (
              'No conflicting lines'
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
          <button
            aria-pressed={threeWay}
            onClick={() => {
              setThreeWay(!threeWay);
              rememberThreeWay(!threeWay);
            }}
          >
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
          <>
            {total === 0 && (
              <div className="notice conflict-no-markers">
                {!file.theirs
                  ? 'The incoming side deleted this file and the current side changed it. '
                  : !file.ours
                    ? 'The current side deleted this file and the incoming side changed it. '
                    : 'Git found no conflicting lines in this file. '}
                Save to keep it as shown below, or choose a whole version or the deletion.
              </div>
            )}
            {total > 0 && (
              <div className="conflict-guide" role="group" aria-label="Conflicts">
                <p>
                  {sidesExplained(operation, branch, theirsLabel === 'incoming' ? '' : theirsLabel)}
                </p>
                <div className="button-row">
                  <button
                    aria-label="Previous conflict"
                    data-tooltip="Previous conflict"
                    disabled={total < 2}
                    onClick={() => goTo(current - 1)}
                  >
                    <ChevronUp size={14} />
                  </button>
                  <span className="conflict-position" aria-live="polite">
                    Conflict {current + 1} of {total}
                  </span>
                  <button
                    aria-label="Next conflict"
                    data-tooltip="Next conflict"
                    disabled={total < 2}
                    onClick={() => goTo(current + 1)}
                  >
                    <ChevronDown size={14} />
                  </button>
                  <button
                    disabled={disabled || resolved === total}
                    data-tooltip="Use the current side for every conflict not yet resolved"
                    onClick={() => takeRest('ours')}
                  >
                    Current for the rest
                  </button>
                  <button
                    disabled={disabled || resolved === total}
                    data-tooltip="Use the incoming side for every conflict not yet resolved"
                    onClick={() => takeRest('theirs')}
                  >
                    Incoming for the rest
                  </button>
                </div>
              </div>
            )}
            {segments.map((segment, i) => {
              if (segment.kind === 'text')
                return (
                  <Context
                    key={i}
                    text={segment.text}
                    edge={
                      segments.length === 1
                        ? 'none'
                        : i === 0
                          ? 'end'
                          : i === segments.length - 1
                            ? 'start'
                            : 'both'
                    }
                  />
                );
              const index = segments.slice(0, i).filter((s) => s.kind === 'conflict').length;
              const choice = choices[index];
              const edit = edits[index];
              const settled = isSettled(choice, edit);
              const both = choice === 'both' || choice === 'theirsFirst';
              const option = (value: Choice, text: string, tooltip: string) => (
                <button
                  aria-pressed={value === 'both' ? both : choice === value}
                  disabled={disabled}
                  data-tooltip={tooltip}
                  onClick={() => {
                    if (value === 'custom' && choice !== 'custom' && edit === undefined)
                      // Start from what the conflict is now, or from both sides.
                      setEdits((now) => {
                        const copy = [...now];
                        copy[index] = resolvedText(segment, choice ?? 'both');
                        return copy;
                      });
                    const pressed = value === 'both' ? both : choice === value;
                    choose(index, pressed ? undefined : value);
                  }}
                >
                  {text}
                </button>
              );
              const side = (kind: 'ours' | 'theirs') =>
                choice === kind || both ? 'chosen' : choice && choice !== 'custom' ? 'dropped' : '';
              return (
                <div
                  className={`conflict-block ${settled ? 'resolved' : ''} ${index === current ? 'current' : ''}`}
                  key={i}
                  ref={(node) => {
                    blockRefs.current[index] = node;
                  }}
                  tabIndex={-1}
                  onFocus={() => setCurrent(index)}
                  onPointerDown={() => setCurrent(index)}
                  role="group"
                  aria-label={`Conflict ${index + 1} of ${total}`}
                >
                  <div className="conflict-block-heading">
                    <strong>
                      Conflict {index + 1} of {total}
                      <span className="conflict-state">{settled ? 'Resolved' : 'Unresolved'}</span>
                    </strong>
                    <div className="button-row">
                      {option('ours', 'Use current', 'Keep only the current side')}
                      {option('theirs', 'Use incoming', 'Keep only the incoming side')}
                      {option('both', 'Use both', 'Keep both sides, one after the other')}
                      {option('custom', 'Edit', 'Write this part yourself')}
                    </div>
                  </div>
                  <div className="conflict-sides">
                    <div className={`conflict-side ours ${side('ours')}`}>
                      <span>Current · {segment.oursLabel || 'HEAD'}</span>
                      <pre>{segment.ours || '(empty)'}</pre>
                    </div>
                    <div className={`conflict-side theirs ${side('theirs')}`}>
                      <span>Incoming · {segment.theirsLabel || 'incoming'}</span>
                      <pre>{segment.theirs || '(empty)'}</pre>
                    </div>
                  </div>
                  {both && (
                    <div className="conflict-result">
                      <div className="conflict-result-heading">
                        <span>
                          Result:{' '}
                          {choice === 'both' ? 'current, then incoming' : 'incoming, then current'}
                        </span>
                        <button
                          disabled={disabled}
                          onClick={() => choose(index, choice === 'both' ? 'theirsFirst' : 'both')}
                        >
                          {choice === 'both' ? 'Put incoming first' : 'Put current first'}
                        </button>
                      </div>
                      <pre>{resolvedText(segment, choice) || '(empty)'}</pre>
                    </div>
                  )}
                  {choice === 'custom' && (
                    <div className="conflict-result editing">
                      <div className="conflict-result-heading">
                        <label htmlFor={`conflict-edit-${index}`}>Result: your own text</label>
                      </div>
                      <textarea
                        id={`conflict-edit-${index}`}
                        className="conflict-edit"
                        spellCheck={false}
                        disabled={disabled}
                        rows={Math.min(20, Math.max(3, (edit ?? '').split('\n').length))}
                        value={edit ?? ''}
                        onChange={(event) => {
                          const value = event.target.value;
                          setEdits((now) => {
                            const copy = [...now];
                            copy[index] = value;
                            return copy;
                          });
                        }}
                      />
                      {!settled && (
                        <small className="conflict-edit-warning">
                          Remove the conflict markers to resolve this conflict.
                        </small>
                      )}
                    </div>
                  )}
                  {segment.base !== null && (
                    <details className="conflict-base">
                      <summary>Original before either change (common ancestor)</summary>
                      <pre>{segment.base || '(empty)'}</pre>
                    </details>
                  )}
                </div>
              );
            })}
          </>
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
            <button
              disabled={disabled}
              data-tooltip={
                file.ours
                  ? 'Replace the whole file with the current version, dropping every incoming change in it, even ones Git merged cleanly'
                  : undefined
              }
              onClick={() => take('ours')}
            >
              {file.ours ? `Use whole current file (${oursLabel})` : 'Accept deletion (current)'}
            </button>
            <button
              disabled={disabled}
              data-tooltip={
                file.theirs
                  ? 'Replace the whole file with the incoming version, dropping every current change in it, even ones Git merged cleanly'
                  : undefined
              }
              onClick={() => take('theirs')}
            >
              {file.theirs
                ? `Use whole incoming file (${theirsLabel})`
                : 'Accept deletion (incoming)'}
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
