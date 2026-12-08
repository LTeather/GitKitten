import { shortRef } from './types';

// Drag and drop between the history, the branch list and the current branch:
// drop a commit to cherry-pick it, or a branch to merge it.
export type DragPayload =
  | { kind: 'commit'; oid: string; label: string }
  | { kind: 'ref'; name: string };

const TYPE = 'application/x-gitkitten';

export function startDrag(data: DataTransfer, payload: DragPayload) {
  writeDrag(data, payload);
  showChip(data, payload);
  markDragging();
}

export function writeDrag(data: DataTransfer, payload: DragPayload) {
  data.effectAllowed = 'copy';
  data.setData(TYPE, JSON.stringify(payload));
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
    payload.kind === 'commit'
      ? `${payload.oid.slice(0, 7)} ${payload.label}`
      : shortRef(payload.name);
  chip.append(action, item);
  document.body.append(chip);
  data.setDragImage(chip, -12, -8);
  // The browser takes its picture once the dragstart handlers have run.
  setTimeout(() => chip.remove());
}

/** Lets the current branch show that it takes the dragged item (`data-dragging`). */
function markDragging() {
  const root = document.documentElement;
  root.dataset.dragging = '';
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
    if (value.kind === 'commit' && /^[0-9a-f]{40}$/.test(value.oid)) return value;
    if (value.kind === 'ref' && /^refs\/(heads|remotes)\//.test(value.name)) return value;
  } catch {
    // Not ours.
  }
  return null;
}
