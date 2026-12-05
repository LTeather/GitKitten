// Static sample snapshot for unit tests and Playwright IPC fixtures; never used for real repos.
import type { Commit, Snapshot } from './types';
const id = (value: number) => value.toString(16).padStart(40, '0');
const subjects = [
  'Merge branch ‘feature/flight-board’',
  'Add live departure status to flight cards',
  'Polish the airport overview',
  'Keep gate assignments in sync',
  'Add a little more room for takeoff',
  'Merge branch ‘fix/passenger-routing’',
  'Fix passengers getting stuck at security',
  'Improve pathfinding around gates',
  'Update terminal signage',
  'Add arrivals board component',
  'Introduce seasonal airport themes',
  'Clean up the simulation loop',
  'Add baggage claim animations',
  'Make room for bigger adventures',
];
export const demoCommits: Commit[] = subjects.map((subject, index) => ({
  oid: id(100 - index),
  parents:
    index === 0
      ? [id(99), id(98)]
      : index === 1
        ? [id(97)]
        : index === 2
          ? [id(96)]
          : index === 5
            ? [id(94), id(93)]
            : index === 6
              ? [id(91)]
              : index === subjects.length - 1
                ? []
                : [id(99 - index)],
  author: index % 3 ? 'Jamie Parker' : 'Alex Morgan',
  email: 'developer@example.com',
  date: new Date(Date.UTC(2026, 11, 4, 15 - index)).toISOString(),
  subject,
}));
export const demoSnapshot: Snapshot = {
  root: '/projects/idle-airways',
  branch: 'main',
  ahead: 2,
  behind: 0,
  upstream: 'origin/main',
  operation: null,
  remotes: ['origin'],
  // main is two commits ahead of origin/main: the merge and the commit it brought in.
  unpushed: [demoCommits[0].oid, demoCommits[1].oid],
  defaultBranch: 'main',
  recentBranches: ['main', 'fix/passenger-routing'],
  remoteUrls: { origin: 'https://github.com/kitten/idle-airways.git' },
  files: [
    {
      path: 'src/components/FlightBoard.tsx',
      originalPath: null,
      index: ' ',
      worktree: 'M',
      additions: 24,
      deletions: 6,
    },
    {
      path: 'src/styles/terminal.css',
      originalPath: null,
      index: ' ',
      worktree: 'M',
      additions: 9,
      deletions: 3,
    },
    {
      path: 'src/hooks/useDepartures.ts',
      originalPath: null,
      index: '?',
      worktree: '?',
      additions: 41,
      deletions: 0,
    },
    {
      path: 'README.md',
      originalPath: null,
      index: 'M',
      worktree: ' ',
      additions: 4,
      deletions: 1,
    },
  ],
  // Each reference carries its commit's date, as the backend reports it.
  references: [
    { name: 'refs/heads/main', oid: id(100), current: true },
    { name: 'refs/heads/feature/flight-board', oid: id(99), current: false },
    { name: 'refs/remotes/origin/main', oid: id(98), current: false },
    { name: 'refs/heads/fix/passenger-routing', oid: id(94), current: false },
    { name: 'refs/tags/v0.8.0', oid: id(90), current: false },
  ].map((ref) => ({
    ...ref,
    date: demoCommits.find((commit) => commit.oid === ref.oid)?.date ?? null,
  })),
  stashes: [{ name: 'stash@{0}', message: 'WIP: a quieter terminal' }],
};
