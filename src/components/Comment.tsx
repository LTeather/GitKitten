import type { ReactNode } from 'react';
import type { GitHubRemote } from '../github';
import { DateText } from './DateText';
import { Markdown } from './Markdown';

/** One message in an issue's or pull request's conversation. */
export function Comment({
  author,
  at,
  body,
  note,
  remote,
  onError,
}: {
  author: string;
  at: string;
  body: string;
  /** What the author did besides writing, such as approving. */
  note?: ReactNode;
  remote: GitHubRemote;
  onError: (message: string) => void;
}) {
  return (
    <div className="issue-comment">
      <small>
        <strong>{author}</strong> {note}· <DateText value={at} />
      </small>
      {body && <Markdown text={body} remote={remote} onError={onError} />}
    </div>
  );
}
