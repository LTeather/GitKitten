import type { Bisect, Commit, Mutation } from '../types';

interface Props {
  bisect: Bisect;
  /** The first bad commit was found just now. */
  found?: boolean;
  /** Loaded commits, to name the ones bisect points at. */
  commits: Commit[];
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onShow: (oid: string) => void;
}

/** Guides a `git bisect`: test the checked-out commit, then mark it. */
export function BisectBar({ bisect, found, commits, busy, onMutate, onShow }: Props) {
  const name = (oid: string | null) => {
    if (!oid) return '';
    const subject = commits.find((commit) => commit.oid === oid)?.subject;
    return subject ? `${oid.slice(0, 7)} “${subject}”` : oid.slice(0, 7);
  };
  const steps = Math.max(1, Math.ceil(Math.log2(Math.max(2, bisect.remaining))));
  const mark = (step: 'good' | 'bad' | 'skip') => void onMutate({ action: `bisect_${step}` });

  return (
    <div className={`bisect-bar${found ? ' found' : ''}`} role="region" aria-label="Bisect">
      {bisect.firstBad ? (
        <p>
          <strong>Found the first bad commit:</strong> {name(bisect.firstBad)}
        </p>
      ) : (
        <p>
          <strong>Bisecting</strong> · about {steps} {steps === 1 ? 'step' : 'steps'} left. Test{' '}
          {name(bisect.current)}, then mark it.
        </p>
      )}
      <div className="bisect-actions">
        {bisect.firstBad ? (
          <button onClick={() => onShow(bisect.firstBad!)}>Show commit</button>
        ) : (
          <>
            <button disabled={busy} onClick={() => mark('good')}>
              Good
            </button>
            <button disabled={busy} onClick={() => mark('bad')}>
              Bad
            </button>
            <button disabled={busy} onClick={() => mark('skip')}>
              Skip
            </button>
          </>
        )}
        <button disabled={busy} onClick={() => void onMutate({ action: 'bisect_reset' })}>
          {bisect.firstBad ? 'Finish bisect' : 'Stop bisect'}
        </button>
      </div>
    </div>
  );
}
