/** The message being written for a repository's next commit. */
export interface CommitDraft {
  summary: string;
  description: string;
  coAuthors: string;
  showCoAuthors: boolean;
}
export const emptyDraft: CommitDraft = {
  summary: '',
  description: '',
  coAuthors: '',
  showCoAuthors: false,
};

/** Replace the summary and description with a full commit message. */
export function loadMessage(draft: CommitDraft, message: string): CommitDraft {
  const [summary, ...rest] = message.split('\n');
  return { ...draft, summary, description: rest.join('\n').trim() };
}
/** Put a message back, but never over one being written. */
export const restoreMessage = (draft: CommitDraft, message: string): CommitDraft =>
  draft.summary.trim() || draft.description.trim() ? draft : loadMessage(draft, message);

/** Add `Closes #12` below whatever is already written. */
export function closeIssue(draft: CommitDraft, number: number): CommitDraft {
  const line = `Closes #${number}`;
  if (draft.description.split('\n').some((item) => item.trim() === line)) return draft;
  const before = draft.description.trimEnd();
  return { ...draft, description: before ? `${before}\n\n${line}` : line };
}

const KEY = 'gitkitten.drafts';
const LIMIT = 20;
const written = (draft: CommitDraft) =>
  !!(draft.summary.trim() || draft.description.trim() || draft.coAuthors.trim());

/** Unfinished messages by repository, as saved when the app last ran. */
export function loadDrafts(): Record<string, CommitDraft> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value as Record<string, Partial<CommitDraft> | null>).map(([root, draft]) => {
        const text = (field: 'summary' | 'description' | 'coAuthors') =>
          typeof draft?.[field] === 'string' ? draft[field] : '';
        return [
          root,
          {
            summary: text('summary'),
            description: text('description'),
            coAuthors: text('coAuthors'),
            showCoAuthors: draft?.showCoAuthors === true,
          },
        ];
      }),
    );
  } catch {
    return {};
  }
}

/** Keep unfinished messages on this device, dropping empty ones and the oldest. */
export function saveDrafts(drafts: Record<string, CommitDraft>) {
  const kept = Object.entries(drafts)
    .filter(([, draft]) => written(draft))
    .slice(-LIMIT);
  try {
    if (kept.length) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, messages last until the app is closed.
  }
}
