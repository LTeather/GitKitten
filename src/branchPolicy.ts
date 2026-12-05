import type { BranchPolicy, Mutation, Snapshot } from './types';

const labels: Record<string, string> = {
  pull_request: 'Pull requests required',
  required_status_checks: 'Status checks required',
  required_signatures: 'Signed commits required',
  required_linear_history: 'Linear history required',
  non_fast_forward: 'Force pushes restricted',
  update: 'Updates restricted',
  deletion: 'Deletion restricted',
  required_deployments: 'Deployments required',
  merge_queue: 'Merge queue required',
};
export const policyLabels = (policy: BranchPolicy) =>
  policy.rules.map((rule) => labels[rule] ?? rule.replaceAll('_', ' '));
export function policyBranch(snapshot: Snapshot, remote: string) {
  return snapshot.upstream?.startsWith(`${remote}/`)
    ? snapshot.upstream.slice(remote.length + 1)
    : snapshot.branch;
}
export function warnForProtected(policy: BranchPolicy, remote: string, request: Mutation) {
  return (
    policy.protected === true &&
    (request.action === 'commit_selected' ||
      (['push', 'push_force_lease'].includes(request.action) &&
        (!request.value || request.value === remote)))
  );
}
