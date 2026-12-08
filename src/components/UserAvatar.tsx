import { useState } from 'react';
import { inSandbox, isSandboxAvatar } from '../sandbox/flag';

/** Someone's GitHub picture, or their initial. The name is always written beside it. */
export function UserAvatar({ login, url }: { login: string; url?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  // Sandbox portraits are fixed local assets; desktop pictures stay on GitHub.
  const allowed =
    (!inSandbox() && url?.startsWith('https://avatars.githubusercontent.com/')) ||
    isSandboxAvatar(url)
      ? url
      : null;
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
