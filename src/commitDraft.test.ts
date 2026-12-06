import { expect, it } from 'vitest';
import { closeIssue, emptyDraft, loadMessage, restoreMessage } from './commitDraft';

it('restores a message only into an empty draft', () => {
  const restored = restoreMessage(emptyDraft, 'Open gates\n\nAll of them.\n');
  expect(restored).toMatchObject({ summary: 'Open gates', description: 'All of them.' });
  expect(restoreMessage(restored, 'Other')).toBe(restored);
  expect(loadMessage(restored, 'Other')).toMatchObject({ summary: 'Other', description: '' });
});
it('adds each closing line once, below the description', () => {
  const draft = { ...emptyDraft, summary: 'Fix', description: 'Why.\n' };
  const closed = closeIssue(draft, 12);
  expect(closed).toMatchObject({ summary: 'Fix', description: 'Why.\n\nCloses #12' });
  expect(closeIssue(closed, 12)).toBe(closed);
  expect(closeIssue(closed, 1).description).toContain('Closes #1');
  expect(closeIssue(emptyDraft, 3).description).toBe('Closes #3');
});
