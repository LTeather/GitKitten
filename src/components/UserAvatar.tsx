import { useState } from 'react';

/** Someone's GitHub picture, or their initial. The name is always written beside it. */
export function UserAvatar({ login, url }: { login: string; url?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  // The content policy allows pictures only from GitHub's own avatar host.
  const allowed = url?.startsWith('https://avatars.githubusercontent.com/') ? url : null;
  return allowed && allowed !== failed ? (
    <img
      className="user-avatar"
      src={allowed}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(allowed)}
    />
  ) : (
    <span className="user-avatar" aria-hidden="true">
      {login.slice(0, 1).toUpperCase()}
    </span>
  );
}
