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
