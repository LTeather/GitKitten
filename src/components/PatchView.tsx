import { useMemo } from 'react';
import { parseDiff } from '../diff';

/** Compact read-only rendering of a GitHub file patch (hunks only, no file header). */
export function PatchView({ patch }: { patch: string }) {
  const lines = useMemo(() => {
    const all = parseDiff(patch);
    // A lone @@ line adds nothing: the line numbers already say where the change is.
    const hunks = all.filter((line) => line.kind === 'header' && line.text.startsWith('@@ '));
    return hunks.length === 1 && all.length > 1 ? all.filter((line) => line !== hunks[0]) : all;
  }, [patch]);
  return (
    <div className="patch-view">
      {lines.map((line, i) => (
        <div className={`diff-line ${line.kind}`} key={i}>
          <span className="line-number">{line.oldLine}</span>
          <span className="line-number">{line.newLine}</span>
          <code>{line.text}</code>
        </div>
      ))}
    </div>
  );
}
