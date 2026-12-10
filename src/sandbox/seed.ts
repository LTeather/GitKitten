// Sample data for the browser sandbox: a small project with history, branches,
// a stash, uncommitted work and pull requests, arranged so that every feature
// has something to act on. Everything here is invented example content.
import { failingLog, GitHubServer, passingLog, type SandboxRun, type ServerRepo } from './github';
import { airportMap, badgePng, nightBadgePng } from './images';
import { ObjectStore, SandboxRepo, type Person, type Tree } from './repo';

export const viewer = {
  login: 'demo-kitten',
  name: 'Demo Kitten',
  email: 'demo-kitten@example.com',
};
const tabby: Person = { name: 'Tabby Reviewer', email: 'tabby@example.com' };
// The address the sandbox's GitHub knows for calico-ops, so avatars and co-authors match.
const calico: Person = { name: 'Calico Ops', email: 'calico-ops@example.com' };
export const SAMPLE_PATH = '/sandbox/idle-airways';
/** A second clone, behind its remote, so the project list shows commits to pull. */
export const TOOLS_PATH = '/sandbox/runway-tools';

const day = 24 * 60 * 60 * 1000;
const ago = (days: number, hours = 0) => Date.now() - days * day - hours * 60 * 60 * 1000;

const board = (title: string, columns: string[], footer = 'Updated every minute') =>
  `import { useDepartures } from '../hooks/useDepartures';

const title = '${title}';

export function FlightBoard() {
  const departures = useDepartures();
  return (
    <section className="flight-board">
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
${columns.map((column) => `            <th>${column}</th>`).join('\n')}
          </tr>
        </thead>
        <tbody>
          {departures.map((flight) => (
            <tr key={flight.id}>
              <td>{flight.time}</td>
              <td>{flight.destination}</td>
              <td>{flight.gate}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="board-footer">${footer}</p>
    </section>
  );
}
`;

const runway = (spacing: number, lighting = 'amber') => `// Runway scheduling for the simulation.
export const RUNWAY_SPACING_SECONDS = ${spacing};
export const RUNWAY_LIGHTS = '${lighting}';

export function nextSlot(lastDeparture: number) {
  return lastDeparture + RUNWAY_SPACING_SECONDS;
}
`;

const terminal = (background: string, accent: string) => `.terminal {
  background: ${background};
  color: #f3f0ff;
}

.flight-board h2 {
  color: ${accent};
  letter-spacing: 0.04em;
}

.board-footer {
  opacity: 0.7;
}
`;

const readme = (extra = '') => `# Idle Airways

A little airport simulator. Keep the departures board moving and the runway clear.

## Running it

npm install
npm run dev
${extra}`;

const runwayNotes = (extra = '') => `# Runway notes

- Planes wait at the hold line until the runway is clear.
- Spacing is set in src/simulation/runway.ts.
${extra}`;
const arrivalsReadme = '\n## Arrivals\n\nThe arrivals board lists the next landings.\n';

const packageJson = (version: string) => `{
  "name": "idle-airways",
  "version": "${version}",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}
`;

const departures = `export interface Departure {
  id: string;
  time: string;
  destination: string;
  gate: string;
}

export function useDepartures(): Departure[] {
  return [
    { id: 'KT101', time: '09:10', destination: 'Lisbon', gate: 'A2' },
    { id: 'KT204', time: '09:45', destination: 'Oslo', gate: 'B7' },
  ];
}
`;

export interface Sandbox {
  store: ObjectStore;
  github: GitHubServer;
  repos: Map<string, SandboxRepo>;
}

export function createSandbox(): Sandbox {
  const store = new ObjectStore();
  const github = new GitHubServer(store, viewer);
  const me: Person = viewer;
  const commit = (
    parent: string | null,
    changes: Tree,
    message: string,
    when: number,
    author = me,
    drop: string[] = [],
  ) => {
    const tree = { ...(parent ? store.get(parent).tree : {}), ...changes };
    for (const path of drop) delete tree[path];
    return store.create(tree, message, parent ? [parent] : [], author, when);
  };

  // Shared history on main.
  const start = commit(
    null,
    {
      'README.md': readme(),
      'package.json': packageJson('0.7.0'),
      'src/components/FlightBoard.tsx': board('Departures', ['Time', 'Destination']),
      'src/simulation/runway.ts': runway(90),
      'src/styles/terminal.css': terminal('#1d1a2e', '#ffcf6e'),
      'public/badge.png': badgePng,
      'docs/airport-map.svg': airportMap(1),
      'docs/runway-notes.md': runwayNotes(),
      'docs/checklist.md':
        '# Release checklist\n\n- Run the simulator for a full day\n- Check the boards at night\n',
      '.gitmodules':
        '[submodule "vendor/runway-tools"]\n\tpath = vendor/runway-tools\n\turl = https://github.com/kitten/runway-tools.git\n',
    },
    'Start the airport simulator',
    ago(14),
  );
  const gates = commit(
    start,
    { 'src/components/FlightBoard.tsx': board('Departures', ['Time', 'Destination', 'Gate']) },
    'Add gates to the departure board',
    ago(12),
    tabby,
  );
  const sync = commit(
    gates,
    { 'src/hooks/useDepartures.ts': departures, 'package.json': packageJson('0.8.0') },
    'Keep gate assignments in sync',
    ago(10),
  );
  // An image changed in history: the map grows a second terminal.
  const map = commit(
    sync,
    { 'docs/airport-map.svg': airportMap(2) },
    'Draw the second terminal on the airport map',
    ago(8),
    calico,
  );
  const spacing = commit(
    map,
    { 'src/simulation/runway.ts': runway(75) },
    'Tune runway spacing',
    ago(7),
    tabby,
  );

  // feature/flight-board edits the board's title and footer, which main also
  // changes later, and both add to the README: merging it into main stops with
  // two conflicts in FlightBoard.tsx, one in README.md and the notes it deletes.
  const live = commit(
    spacing,
    {
      'src/components/FlightBoard.tsx': board(
        'Live departures',
        ['Time', 'Destination', 'Gate'],
        'Updated live',
      ),
      'README.md': readme(
        '\n## Live status\n\nThe board shows each flight as on time, boarding or delayed.\n',
      ),
    },
    'Show live departure status',
    ago(5),
  );
  const tidy = commit(live, {}, 'Remove the old runway notes', ago(4, 22), me, [
    'docs/runway-notes.md',
  ]);
  const badge = commit(
    tidy,
    {
      'src/components/StatusBadge.tsx':
        'export const StatusBadge = ({ status }: { status: string }) => (\n  <span className={`badge ${status}`}>{status}</span>\n);\n',
    },
    'Add a flight status badge',
    ago(4, 20),
  );
  const rename = commit(
    spacing,
    {
      'src/components/FlightBoard.tsx': board(
        'Departures today',
        ['Time', 'Destination', 'Gate'],
        'Refreshed every minute',
      ),
      'docs/runway-notes.md': runwayNotes('- Night flights use the teal lights.\n'),
    },
    'Rename the departure board',
    ago(4),
  );
  // fix/passenger-routing touches its own file, so it merges cleanly anywhere.
  const routing = commit(
    spacing,
    {
      'src/simulation/passengers.ts':
        'export function routeToGate(gate: string) {\n  return ["security", "lounge", gate];\n}\n',
    },
    'Stop passengers queueing at security',
    ago(3),
    tabby,
  );
  // Local main is one commit ahead of what was last fetched.
  const arrivals = commit(
    rename,
    {
      'README.md': readme(arrivalsReadme),
      'src/components/ArrivalsBoard.tsx':
        'export function ArrivalsBoard() {\n  return <section className="arrivals-board">Arrivals</section>;\n}\n',
    },
    'Add an arrivals board',
    ago(2),
  );
  // Only on the server until you fetch: a teammate's change to main.
  const lights = commit(
    rename,
    { 'src/simulation/runway.ts': runway(75, 'teal') },
    'Tune runway lighting',
    ago(1),
    tabby,
  );
  const gateLights = commit(
    lights,
    { 'src/styles/terminal.css': terminal('#1d1a2e', '#7ee0c3') },
    'Light up the gates',
    ago(0, 20),
    tabby,
  );
  const night = commit(
    rename,
    { 'src/styles/terminal.css': terminal('#0d0b17', '#ffcf6e') },
    'Try a night-time terminal',
    ago(0, 6),
    tabby,
  );

  // For branch cleanup: one branch already merged, one whose remote branch is gone.
  const radar = commit(
    start,
    {
      'src/simulation/radar.ts':
        'export const sweepSeconds = 4;\nexport const rings = [5, 10, 20];\n',
    },
    'Sketch a radar sweep',
    ago(11),
    calico,
  );
  // For Recover lost commits: a branch deleted before its commit was merged.
  const bigFont = commit(
    rename,
    {
      'src/components/ArrivalsBoard.tsx':
        'export function ArrivalsBoard() {\n  return <section className="arrivals-board large">Arrivals</section>;\n}\n',
    },
    'Try a bigger arrivals font',
    ago(2, 4),
  );

  /** A job that started 20 seconds after its run was created at `created`. */
  const job = (
    created: number,
    id: number,
    name: string,
    conclusion: 'success' | 'failure' | null = 'success',
    output: string[] = [],
  ): SandboxRun['jobs'][number] => {
    const status = conclusion ? 'completed' : 'in_progress';
    const started = created + 20_000;
    return {
      id,
      name,
      status,
      conclusion,
      started_at: new Date(started).toISOString(),
      completed_at: conclusion && new Date(started + (35 + (id % 100) * 17) * 1000).toISOString(),
      steps: [
        { name: 'Check out', number: 1, status: 'completed', conclusion: 'success' },
        { name: `Run npm run ${name}`, number: 2, status, conclusion },
      ],
      log: conclusion === 'failure' ? failingLog(name, output) : passingLog(name),
    };
  };
  // When each workflow run was created. The newest is still running, so it began minutes ago.
  const gatesRun = ago(0, 0.1);
  const boardRun = ago(4, 20);
  const renameRun = ago(5);
  const server: ServerRepo = {
    key: 'kitten/idle-airways',
    url: 'https://github.com/kitten/idle-airways.git',
    private: true,
    description: 'A little airport simulator (sandbox sample)',
    defaultBranch: 'main',
    refs: new Map([
      ['main', lights],
      ['feature/flight-board', badge],
      ['fix/passenger-routing', routing],
      ['feature/gate-lights', gateLights],
      ['experiment/night-mode', night],
    ]),
    // The released tag is on GitHub too, so the sample starts with no tags to push.
    tags: new Map([['v0.8.0', sync]]),
    releases: [
      {
        id: 1,
        tag_name: 'v0.8.0',
        target_commitish: 'main',
        name: 'Smoother runways',
        body: '## Highlights\n\n- Planes keep their place in the queue\n- The clock stays in step with the **tower**',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/kitten/idle-airways/releases/tag/v0.8.0',
        created_at: new Date(ago(6)).toISOString(),
        published_at: new Date(ago(6)).toISOString(),
        author: { login: 'tabby-reviewer' },
        assets: [
          {
            id: 1,
            name: 'idle-airways-0.8.0.zip',
            size: 4_812_390,
            download_count: 128,
            browser_download_url:
              'https://github.com/kitten/idle-airways/releases/download/v0.8.0/idle-airways-0.8.0.zip',
          },
        ],
      },
    ],
    reactions: new Map([
      ['issue:14', new Map([['rocket', new Set(['calico-ops'])]])],
      ['issue_comment:3', new Map([['+1', new Set(['calico-ops', viewer.login])]])],
      ['issue:12', new Map([['eyes', new Set(['calico-ops'])]])],
    ]),
    pulls: [
      {
        number: 13,
        title: 'Try a night-time terminal',
        body: 'Still exploring colours. Not ready yet.',
        head: 'experiment/night-mode',
        base: 'main',
        draft: true,
        user: 'tabby-reviewer',
        state: 'open',
        merged: false,
        updated: ago(0, 6),
        reviews: [],
      },
      {
        number: 14,
        title: 'Light up the gates',
        body: 'Gives the **departure board** a teal accent to match the runway lights.\n\n- [x] Pick a teal\n- [ ] Check it at night\n\n```css\n.gate { color: #2fb8a6; }\n```\n\nRelated to #11. Try approving and squash-merging this one.',
        head: 'feature/gate-lights',
        base: 'main',
        draft: false,
        user: 'tabby-reviewer',
        state: 'open',
        merged: false,
        updated: ago(0, 20),
        reviews: [
          {
            id: 1,
            user: { login: 'calico-ops' },
            body: 'Looks good on the **night shift** screens too.',
            state: 'APPROVED',
            submitted_at: new Date(ago(0, 18)).toISOString(),
          },
        ],
        discussion: [
          {
            id: 3,
            body: 'Should the arrivals board get the same teal?',
            user: { login: 'tabby-reviewer' },
            created_at: new Date(ago(0, 17)).toISOString(),
          },
        ],
        reviewers: [viewer.login],
        comments: [
          {
            id: 1,
            body: 'Teal reads nicely against the dark board.',
            path: 'src/styles/terminal.css',
            line: 7,
            side: 'RIGHT',
            user: { login: 'tabby-reviewer' },
            created_at: new Date(ago(0, 19)).toISOString(),
          },
        ],
      },
      {
        number: 15,
        title: 'Live departure board',
        body: 'Shows live departure status and a status badge.\n\nThis conflicts with "Rename the departure board" on main.',
        head: 'feature/flight-board',
        base: 'main',
        draft: false,
        user: viewer.login,
        state: 'open',
        merged: false,
        updated: ago(4, 20),
        reviews: [],
      },
    ],
    nextNumber: 16,
    labels: ['bug', 'board', 'documentation', 'enhancement', 'good first issue'],
    people: [viewer.login, 'tabby-reviewer', 'calico-ops'],
    issues: [
      {
        number: 12,
        title: 'Departure board flickers at midnight',
        body: 'The board redraws twice when the date changes, so every row flashes.\n\nTry **Create branch** here, or **Close with commit**.',
        user: 'tabby-reviewer',
        labels: ['bug', 'board'],
        assignees: [viewer.login],
        state: 'open',
        reason: null,
        updated: ago(0, 9),
        comments: [
          {
            id: 1,
            body: 'I see this too, but only while a flight is boarding.',
            user: { login: viewer.login },
            created_at: new Date(ago(0, 8)).toISOString(),
          },
        ],
      },
      {
        number: 11,
        title: 'Announce gate changes',
        body: 'Passengers miss a gate change unless they look at the board again.',
        user: viewer.login,
        labels: ['enhancement'],
        state: 'open',
        reason: null,
        updated: ago(3),
        comments: [],
      },
      {
        number: 9,
        title: 'Passengers queue at closed gates',
        body: 'Fixed by the new routing.',
        user: 'tabby-reviewer',
        labels: ['bug'],
        state: 'closed',
        reason: 'completed',
        updated: ago(12),
        comments: [],
      },
    ],
    workflows: [
      { id: 1, name: 'CI', path: '.github/workflows/ci.yml', text: 'on: [push, pull_request]\n' },
      {
        id: 2,
        name: 'Deploy',
        path: '.github/workflows/deploy.yml',
        text: `on:
  workflow_dispatch:
    inputs:
      airport:
        description: Airport to deploy to
        type: choice
        options: [staging, production]
      message:
        description: Release message
        required: true
      notify:
        description: Tell the team
        type: boolean
        default: true
`,
      },
    ],
    runs: [
      {
        id: 20_000_000_003,
        name: 'CI',
        title: 'Light up the gates',
        number: 42,
        event: 'pull_request',
        branch: 'feature/gate-lights',
        sha: gateLights,
        created: gatesRun,
        jobs: [
          job(gatesRun, 303, 'build'),
          job(gatesRun, 302, 'lint'),
          job(gatesRun, 301, 'e2e', null),
        ],
      },
      {
        id: 20_000_000_002,
        name: 'CI',
        title: 'Live departure board',
        number: 41,
        event: 'pull_request',
        branch: 'feature/flight-board',
        sha: badge,
        created: boardRun,
        jobs: [
          job(boardRun, 202, 'build', 'failure', [
            'src/components/StatusBadge.tsx:4:10',
            "\u001b[31merror\u001b[0m TS2322: Type 'string' is not assignable to type 'Status'.",
            "##[error]Type 'string' is not assignable to type 'Status'.",
          ]),
          job(boardRun, 201, 'lint'),
        ],
      },
      {
        id: 20_000_000_001,
        name: 'CI',
        title: 'Rename the departure board',
        number: 40,
        event: 'push',
        branch: 'main',
        sha: rename,
        created: renameRun,
        jobs: [job(renameRun, 102, 'build'), job(renameRun, 101, 'lint')],
      },
    ],
    checks: new Map([
      [
        gateLights,
        [
          { name: 'build', state: 'success', url: 'https://github.com/kitten/idle-airways/runs/1' },
          { name: 'lint', state: 'success', url: null },
          { name: 'e2e', state: 'pending', url: null },
        ],
      ],
      [
        badge,
        [
          { name: 'build', state: 'failure', url: 'https://github.com/kitten/idle-airways/runs/2' },
          { name: 'lint', state: 'success', url: null },
        ],
      ],
    ]),
    // Sample alerts with made-up packages, so no real advisory is implied.
    security: {
      dependabot: {
        alerts: [
          {
            source: 'dependabot',
            number: 3,
            severity: 'critical',
            summary: 'Crafted schedules can run code while parsing',
            subject: 'flight-schedule-parser',
            origin: 'npm',
            path: 'package-lock.json',
            line: null,
            fixed_in: '2.4.1',
            url: 'https://github.com/kitten/idle-airways/security/dependabot/3',
            created: new Date(ago(3)).toISOString(),
            updated: new Date(ago(1)).toISOString(),
          },
          {
            source: 'dependabot',
            number: 2,
            severity: 'medium',
            summary: 'Unbounded memory use when reading large gate maps',
            subject: 'gate-map-loader',
            origin: 'npm',
            path: 'package-lock.json',
            line: null,
            fixed_in: null,
            url: 'https://github.com/kitten/idle-airways/security/dependabot/2',
            created: new Date(ago(9)).toISOString(),
            updated: new Date(ago(9)).toISOString(),
          },
        ],
        unavailable: null,
        complete: true,
      },
      code_scanning: {
        alerts: [
          {
            source: 'code_scanning',
            number: 7,
            severity: 'high',
            summary: 'Flight names are written to the page as HTML',
            subject: 'js/xss-through-dom',
            origin: 'CodeQL',
            path: 'src/components/FlightBoard.tsx',
            line: 14,
            fixed_in: null,
            url: 'https://github.com/kitten/idle-airways/security/code-scanning/7',
            created: new Date(ago(5)).toISOString(),
            updated: new Date(ago(2)).toISOString(),
          },
          {
            source: 'code_scanning',
            number: 6,
            severity: 'low',
            summary: 'Unused variable',
            subject: 'js/unused-local-variable',
            origin: 'CodeQL',
            path: 'src/hooks/useClock.ts',
            line: 3,
            fixed_in: null,
            url: 'https://github.com/kitten/idle-airways/security/code-scanning/6',
            created: new Date(ago(12)).toISOString(),
            updated: new Date(ago(12)).toISOString(),
          },
        ],
        unavailable: null,
        complete: true,
      },
    },
  };
  github.repos.set(server.key, server);

  const toolsStart = commit(
    null,
    {
      'README.md': '# Runway tools\n\nSmall helpers for planning runway slots.\n',
      'slots.ts':
        'export const slots = (count: number) => Array.from({ length: count }, (_, i) => i * 75);\n',
    },
    'Create runway tools',
    ago(30),
    tabby,
  );
  // Teammates pushed twice since the local clone last fetched once.
  const toolsGaps = commit(
    toolsStart,
    {
      'slots.ts':
        'export const slots = (count: number, gap = 75) =>\n  Array.from({ length: count }, (_, i) => i * gap);\n',
    },
    'Let slot gaps be configured',
    ago(2),
    tabby,
  );
  const toolsDocs = commit(
    toolsGaps,
    {
      'README.md':
        '# Runway tools\n\nSmall helpers for planning runway slots.\n\n`slots(4, 90)` spaces four slots 90 seconds apart.\n',
    },
    'Document slot gaps',
    ago(0, 45),
    tabby,
  );
  const toolsServer = {
    key: 'kitten/runway-tools',
    url: 'https://github.com/kitten/runway-tools.git',
    private: false,
    description: 'Helpers for planning runway slots (sandbox sample)',
    defaultBranch: 'main',
    refs: new Map([['main', toolsDocs]]),
    pulls: [],
    nextNumber: 1,
  };
  github.repos.set(toolsServer.key, toolsServer);
  // Already one commit behind from an earlier fetch; a background fetch finds the second.
  const tools = new SandboxRepo(TOOLS_PATH, store, me);
  tools.remote = toolsServer;
  tools.refs = new Map([
    ['refs/heads/main', toolsStart],
    ['refs/remotes/origin/main', toolsGaps],
  ]);
  tools.upstreams.set('main', 'origin/main');
  tools.head = { branch: 'main' };
  tools.index = { ...store.get(toolsStart).tree };
  tools.worktree = { ...tools.index };

  // The local clone, last fetched before the teammate's lighting commit.
  const local = new SandboxRepo(SAMPLE_PATH, store, me);
  local.resolveRemote = (url) => github.byUrl(url);
  local.remote = server;
  local.refs = new Map([
    ['refs/heads/main', arrivals],
    ['refs/heads/feature/flight-board', badge],
    ['refs/heads/fix/passenger-routing', routing],
    ['refs/remotes/origin/main', rename],
    ['refs/remotes/origin/feature/flight-board', badge],
    ['refs/remotes/origin/fix/passenger-routing', routing],
    ['refs/heads/fix/typo-in-readme', gates],
    ['refs/heads/feature/old-radar', radar],
    ['refs/heads/release/0.8', sync],
    ['refs/tags/v0.8.0', sync],
  ]);
  for (const branch of [
    'main',
    'feature/flight-board',
    'fix/passenger-routing',
    'feature/old-radar',
  ])
    local.upstreams.set(branch, `origin/${branch}`);
  // Deleting a branch is noted like Git's reflog, so its commit can be recovered.
  local.refs.set('refs/heads/spike/big-font', bigFont);
  local.refs.delete('refs/heads/spike/big-font');
  // release/0.8 is checked out in a linked worktree beside this one.
  local.worktrees = [{ path: '/sandbox/idle-airways-release', branch: 'release/0.8' }];
  local.submodules = [{ path: 'vendor/runway-tools', oid: toolsDocs, state: 'uninitialized' }];
  // Some checkout history, so the branch dropdown has recent branches to show.
  local.recent = ['main', 'fix/passenger-routing'];
  const tree = store.get(arrivals).tree;
  local.index = {
    ...tree,
    'README.md': readme(arrivalsReadme + '\nSee docs/simulation.md for how the runway works.\n'),
  };
  local.worktree = {
    ...local.index,
    // Two separate edits, so the file can be committed hunk by hunk.
    'src/components/FlightBoard.tsx': board(
      'Departures now boarding',
      ['Time', 'Destination', 'Gate'],
      'Updated every 30 seconds',
    ),
    'src/styles/terminal.css': terminal('#1d1a2e', '#ffcf6e').replace(
      'opacity: 0.7',
      'opacity: 0.6',
    ),
    'src/hooks/useGates.ts': "export function useGates() {\n  return ['A2', 'B7', 'C1'];\n}\n",
    // An image to compare in 2-up, swipe, onion skin and difference.
    'public/badge.png': nightBadgePng,
  };
  delete local.worktree['docs/checklist.md'];
  local.stashes = [
    {
      message: 'On main: WIP: bump the version',
      index: { ...tree },
      worktree: { ...tree, 'package.json': packageJson('0.9.0') },
    },
  ];
  return {
    store,
    github,
    repos: new Map([
      [SAMPLE_PATH, local],
      [TOOLS_PATH, tools],
    ]),
  };
}
