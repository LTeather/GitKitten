import { expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import { policyBranch, policyLabels, warnForProtected } from './branchPolicy';
it('warns for protected commits and matching push remotes without treating unknown as safe', () => {
  const policy = {
    protected: true,
    rules: ['pull_request', 'required_status_checks'],
    rulesAvailable: true,
    rulesTruncated: false,
  };
  expect(warnForProtected(policy, 'origin', { action: 'commit_selected' })).toBe(true);
  expect(warnForProtected(policy, 'origin', { action: 'push_force_lease' })).toBe(true);
  expect(warnForProtected(policy, 'origin', { action: 'push', value: 'other' })).toBe(false);
  expect(warnForProtected({ ...policy, protected: null }, 'origin', { action: 'push' })).toBe(
    false,
  );
  expect(policyLabels(policy)).toEqual(['Pull requests required', 'Status checks required']);
  expect(policyBranch({ ...demoSnapshot, upstream: 'origin/release/next' }, 'origin')).toBe(
    'release/next',
  );
});
