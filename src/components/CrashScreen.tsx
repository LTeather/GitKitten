import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';

const PLAIN_START = 'gitkitten.plainStart';

/** Whether to start without the last repository, as chosen after a crash; asked once. */
export function takePlainStart() {
  try {
    const plain = sessionStorage.getItem(PLAIN_START) === 'true';
    sessionStorage.removeItem(PLAIN_START);
    return plain;
  } catch {
    return false;
  }
}

function restart(plain: boolean) {
  try {
    if (plain) sessionStorage.setItem(PLAIN_START, 'true');
  } catch {
    // Without storage, the last repository opens again.
  }
  location.reload();
}

/** What went wrong, for a bug report. It stays here unless the user copies it. */
export function crashDetails(error: unknown, components?: string | null) {
  const { name, message, stack } =
    error instanceof Error ? error : { name: 'Error', message: String(error), stack: '' };
  return [
    `GitKitten ${__APP_VERSION__}`,
    navigator.userAgent,
    '',
    // Chromium starts the stack with the message; WebKit leaves it out.
    ...(stack?.includes(message) ? [] : [`${name}: ${message}`]),
    ...(stack ? [stack.trim()] : []),
    ...(components ? ['', 'Shown in:', components.trim()] : []),
  ].join('\n');
}

interface State {
  error: unknown;
  crashed: boolean;
  components?: string | null;
}

/** Shows what happened when the interface fails, where React would leave nothing. */
export class CrashGuard extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, crashed: false };
  static getDerivedStateFromError(error: unknown): State {
    return { error, crashed: true };
  }
  componentDidCatch(_: unknown, info: ErrorInfo) {
    this.setState({ components: info.componentStack });
  }
  render() {
    return this.state.crashed ? (
      <CrashScreen details={crashDetails(this.state.error, this.state.components)} />
    ) : (
      this.props.children
    );
  }
}

function CrashScreen({ details }: { details: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  return (
    <main className="crash-screen" role="alert">
      <img src="/brand/gitkitten-app-icon.png" alt="" width={72} height={72} />
      <h1>Something went wrong</h1>
      <p>
        GitKitten could not show this screen. Your files and commits are not affected, and any Git
        operation that was running carries on. If this happens again as soon as the repository
        opens, reload without it.
      </p>
      <div className="button-row">
        <button className="primary" autoFocus onClick={() => restart(false)}>
          <RefreshCw size={14} /> Reload
        </button>
        <button onClick={() => restart(true)}>Reload without the repository</button>
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(details)
              .then(() => setCopied('yes'))
              .catch(() => setCopied('failed'))
          }
        >
          {copied === 'yes' ? <Check size={14} /> : <Copy size={14} />}
          {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy details'}
        </button>
      </div>
      <details>
        <summary>Details</summary>
        <p>They can name files or folders, so read them before sharing.</p>
        <pre>{details}</pre>
      </details>
    </main>
  );
}
