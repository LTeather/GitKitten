import type { ReactNode } from 'react';
import type { GitHubRemote } from '../github';
import { DateText } from './DateText';
import { Markdown } from './Markdown';
import { UserAvatar } from './UserAvatar';

/** One message in an issue's or pull request's conversation. */
export function Comment({
  author,
  avatarUrl,
  at,
  body,
  note,
  remote,
  onError,
}: {
  author: string;
  avatarUrl?: string | null;
  at: string;
  body: string;
  /** What the author did besides writing, such as approving. */
  note?: ReactNode;
  remote: GitHubRemote;
  onError: (message: string) => void;
}) {
  return (
    <div className={`issue-comment${body ? '' : ' event'}`}>
      <UserAvatar login={author} url={avatarUrl} />
      <div className="comment-box">
        <div className="comment-head">
          <strong>{author}</strong> {note}· <DateText value={at} />
        </div>
        {body && <Markdown text={body} remote={remote} onError={onError} />}
      </div>
    </div>
  );
}
