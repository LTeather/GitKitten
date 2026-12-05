// Drag and drop between the history, the branch list and the current branch:
// drop a commit to cherry-pick it, or a branch to merge it.
export type DragPayload =
  | { kind: 'commit'; oid: string; label: string }
  | { kind: 'ref'; name: string };

const TYPE = 'application/x-gitkitten';

export function startDrag(data: DataTransfer, payload: DragPayload) {
  data.effectAllowed = 'copy';
  data.setData(TYPE, JSON.stringify(payload));
  data.setData('text/plain', payload.kind === 'commit' ? payload.oid : payload.name);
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
