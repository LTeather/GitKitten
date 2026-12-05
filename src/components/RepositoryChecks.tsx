import { ShieldCheck } from 'lucide-react';
import { type BranchPolicy } from '../types';
import { policyLabels } from '../branchPolicy';

/** A bar above the workspace that appears only when GitHub protects the current branch. */
export function RepositoryChecks({
  policy,
  onBranch,
}: {
  policy: BranchPolicy | null;
  onBranch: () => void;
}) {
  if (!policy?.protected) return null;
  return (
    <div className="repository-checks">
      <span
        className="branch-protection"
        data-tooltip={
          policyLabels(policy).join(' · ') ||
          'GitHub reports this branch as protected. Detailed rules may require additional access.'
        }
      >
        <ShieldCheck size={14} /> Protected branch <button onClick={onBranch}>New branch</button>
      </span>
    </div>
  );
}
