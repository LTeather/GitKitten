import type { DragEvent } from 'react';
import { shortRef } from './types';

// Drag and drop between the history, the branch list and the current branch:
// drop a commit to cherry-pick it, or a branch to merge it. A commit can also be
// dropped on another local branch, to cherry-pick it there.
export type DragPayload = CommitDrag | { kind: 'ref'; name: string };
/**
 * The commit under the pointer, with `oids` when it is one of several picked commits:
 * all of them, oldest first, so they apply in history order.
 */
export type CommitDrag = { kind: 'commit'; oid: string; label: string; oids?: string[] };

/** The commits a drag carries, oldest first. */
export const draggedOids = (drop: CommitDrag) => drop.oids ?? [drop.oid];

const TYPE = 'application/x-gitkitten';

export function startDrag(data: DataTransfer, payload: DragPayload) {
  writeDrag(data, payload);
  showChip(data, payload);
  markDragging(payload.kind);
}

export function writeDrag(data: DataTransfer, payload: DragPayload) {
  data.effectAllowed = 'copy';
  data.setData(TYPE, JSON.stringify(payload));
  // Its kind as a type of its own, which dragover can see before the drop.
  data.setData(`${TYPE}-${payload.kind}`, '');
  data.setData('text/plain', payload.kind === 'commit' ? payload.oid : payload.name);
}

/** What dropping it does, shown at the pointer instead of a picture of the row. */
function showChip(data: DataTransfer, payload: DragPayload) {
  const chip = document.createElement('div');
  chip.className = 'drag-chip';
  const action = document.createElement('strong');
  action.textContent = payload.kind === 'commit' ? 'Cherry-pick' : 'Merge';
  const item = document.createElement('span');
  item.textContent =
    payload.kind !== 'commit'
      ? shortRef(payload.name)
      : payload.oids && payload.oids.length > 1
        ? `${payload.oids.length} commits`
        : `${payload.oid.slice(0, 7)} ${payload.label}`;
  chip.append(action, item);
  document.body.append(chip);
  data.setDragImage(chip, -12, -8);
  // The browser takes its picture once the dragstart handlers have run.
  setTimeout(() => chip.remove());
}

/**
 * Lets places that take the dragged item show it (`data-dragging`, set to its kind):
 * the current branch takes both, other local branches only commits.
 */
function markDragging(kind: DragPayload['kind']) {
  const root = document.documentElement;
  root.dataset.dragging = kind;
  const ended = new AbortController();
  const end = () => {
    delete root.dataset.dragging;
    ended.abort();
  };
  // A row scrolled or refreshed away never reports `dragend`, but the pointer only
  // moves again once the drag is over.
  for (const type of ['dragend', 'drop', 'pointermove', 'pointerdown'])
    window.addEventListener(type, end, { capture: true, signal: ended.signal });
}

/**
 * The dragged item, or during dragover (`peek`) just whether there is one:
 * browsers only reveal the data on drop, so dragover checks the type.
 */
export function readDrag(data: DataTransfer, peek: true): boolean;
export function readDrag(data: DataTransfer): DragPayload | null;
export function readDrag(data: DataTransfer, peek = false): DragPayload | boolean | null {
  if (peek) return data.types.includes(TYPE);
  try {
    const value = JSON.parse(data.getData(TYPE)) as DragPayload;
    const full = (oid: unknown) => typeof oid === 'string' && /^[0-9a-f]{40}$/.test(oid);
    if (
      value.kind === 'commit' &&
      full(value.oid) &&
      (value.oids === undefined ||
        (Array.isArray(value.oids) &&
          value.oids.length >= 1 &&
          value.oids.length <= 100 &&
          value.oids.every(full) &&
          value.oids.includes(value.oid)))
    )
      return value;
    if (value.kind === 'ref' && /^refs\/(heads|remotes)\//.test(value.name)) return value;
  } catch {
    // Not ours.
  }
  return null;
}

/**
 * Handlers that let an element take a dragged commit, marked `dropping` while one is
 * over it. Dragged branches pass by: only commits are picked onto another branch.
 * Give the element the `takes-commit` class so it glows while a commit is dragged.
 */
export function commitDrop(onCommit: (drop: CommitDrag) => void) {
  const over = (event: DragEvent<HTMLElement>, on: boolean) =>
    event.currentTarget.classList.toggle('dropping', on);
  return {
    onDragOver(event: DragEvent<HTMLElement>) {
      if (!event.dataTransfer.types.includes(`${TYPE}-commit`)) return;
      event.preventDefault();
      // Not the commit row's own drop handling, nor the current branch's.
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'copy';
      over(event, true);
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      over(event, false);
    },
    onDrop(event: DragEvent<HTMLElement>) {
      over(event, false);
      const drop = readDrag(event.dataTransfer);
      if (drop?.kind !== 'commit') return;
      event.preventDefault();
      event.stopPropagation();
      onCommit(drop);
    },
  };
}
