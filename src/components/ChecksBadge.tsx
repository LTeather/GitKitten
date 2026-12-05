import { useEffect, useState } from 'react';
import { CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import { api } from '../api';
import { checksSummary, type Check } from '../github';

// One request per commit for a short while, however many views show it.
const cache = new Map<string, { at: number; checks: Promise<Check[]> }>();
const FRESH = 60_000;

function loadChecks(owner: string, repo: string, sha: string) {
  const key = `${owner}/${repo}@${sha}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH) return hit.checks;
  const checks = api.githubChecks(owner, repo, sha);
  if (cache.size > 300) cache.clear();
  cache.set(key, { at: Date.now(), checks });
  checks.catch(() => cache.delete(key));
  return checks;
}

/** A commit's overall CI state as a small icon and count; nothing without checks. */
export function ChecksBadge({
  remote,
  sha,
}: {
  remote: { owner: string; repo: string } | null;
  sha: string | undefined;
}) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  useEffect(() => {
    setChecks(null);
    if (!remote || !sha) return;
    let current = true;
    void loadChecks(remote.owner, remote.repo, sha)
      .then((result) => current && setChecks(result))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [remote?.owner, remote?.repo, sha]); // remote is re-created by parents; compare its parts.
  const state = checks && checksSummary(checks);
  if (!checks || !state || state === 'neutral' || state === 'skipped') return null;
  const passed = checks.filter((check) => check.state === 'success').length;
  const label =
    state === 'failure'
      ? `Checks failing: ${checks.filter((check) => check.state === 'failure').length} of ${checks.length}`
      : state === 'pending'
        ? `Checks in progress: ${passed} of ${checks.length} passed`
        : `All ${checks.length} checks passed`;
  const Icon = state === 'success' ? CircleCheck : state === 'failure' ? CircleX : CircleDashed;
  return (
    <span className={`checks-badge ${state}`} role="img" aria-label={label} data-tooltip={label}>
      <Icon size={12} aria-hidden="true" />
      {passed}/{checks.length}
    </span>
  );
}
