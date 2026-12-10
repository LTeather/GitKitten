import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  CircleX,
  Copy,
  ExternalLink,
  Play,
  RotateCw,
  ScrollText,
} from 'lucide-react';
import { useGrowth } from '../hooks/useFold';
import { useNow } from '../hooks/useNow';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import {
  jobDuration,
  logLines,
  progressLabel,
  progressState,
  type JobLog,
  type LogLine,
  type LogSpan,
  type RunAction,
  type WorkflowJob,
  type WorkflowRun,
  type WorkflowStep,
} from '../issues';
import { isMuted, toggleMute, useMutedWorkflows } from '../mutes';
import { errorMessage } from '../types';
import { CheckIcon } from './CheckIcon';
import { showCopied } from '../copied';
import { DateText } from './DateText';
import { ItemCard } from './ItemCard';
import { Modal } from './Modal';
import { Pagination } from './Pagination';
import { RunWorkflow } from './RunWorkflow';
import { Spinner } from './Spinner';
import { useToast } from './Toasts';

interface Props {
  remote: GitHubRemote;
  /** A run to show open, such as one a notice was about; a new object asks again. */
  focus?: { id: number } | null;
  /** Changes when the panel's refresh button is used. */
  generation: number;
  onLoading: (loading: boolean) => void;
  /** Branches on GitHub, and the one to run workflows on first. */
  branches: string[];
  branch: string | null;
  onError: (message: string) => void;
  onSettings: () => void;
}

/** When to look for a run after starting it: GitHub needs a moment to list it. */
const STARTED = [2_000, 5_000, 10_000];
/** How often unfinished runs are checked again while this tab is open. */
const POLL = 10_000;
/** How often a running job is checked while its steps are being followed. */
const FOLLOW = 4_000;

/** A job or step still under way, whose time counts up. */
const running = (item: { status: string | null; started_at?: string | null }) =>
  item.status === 'in_progress' && !!item.started_at;

function StateIcon({
  item,
  size = 13,
}: {
  item: { status: string | null; conclusion: string | null };
  size?: number;
}) {
  const state = progressState(item);
  return (
    <span className={`run-state ${state}`} role="img" aria-label={progressLabel(item)}>
      <CheckIcon state={state} size={size} />
    </span>
  );
}

/** Recent workflow runs: their jobs and logs, and re-running or cancelling them. */
export function ActionsPanel({
  remote,
  focus,
  generation,
  onLoading,
  branches,
  branch,
  onError,
  onSettings,
}: Props) {
  const [startOn, setStartOn] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [started, setStarted] = useState(0);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => onLoading(loading), [loading, onLoading]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  // Counts background checks, so an open run reloads its jobs too.
  const [poll, setPoll] = useState(0);
  const { owner, repo } = remote;
  const shown = useRef('');
  useEffect(() => {
    if (focus) setSelected(focus.id);
  }, [focus]);

  useEffect(() => {
    let current = true;
    const view = `${owner}/${repo}/${page}/${generation}`;
    const background = shown.current === view;
    shown.current = view;
    if (!background) {
      setLoading(true);
      setError('');
    }
    void api
      .github<{ workflow_runs: WorkflowRun[] }>('runs', page, owner, repo)
      .then(({ workflow_runs }) => {
        if (!current) return;
        setRuns(workflow_runs);
        setMore(workflow_runs.length >= 50);
        setError('');
      })
      .catch((error) => {
        // A failed background check keeps the runs already shown.
        if (!current || background) return;
        setRuns([]);
        setMore(false);
        setError(errorMessage(error));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [owner, repo, page, generation, poll]);

  const unfinished = runs.some((run) => run.status !== 'completed');
  const now = useNow(runs.some((run) => run.status === 'in_progress' && !!run.run_started_at));
  useEffect(() => {
    if (!unfinished) return;
    const timer = setInterval(() => {
      if (!document.hidden) setPoll((value) => value + 1);
    }, POLL);
    return () => clearInterval(timer);
  }, [unfinished]);

  useEffect(() => {
    if (!started) return;
    const timers = STARTED.map((delay) => setTimeout(() => setPoll((value) => value + 1), delay));
    return () => timers.forEach(clearTimeout);
  }, [started]);

  /** Without a pushed current branch, start from the default one. */
  async function openForm() {
    if (branch) return setStartOn(branch);
    setOpening(true);
    try {
      const details = await api.github<{ default_branch: string }>('repo', 1, owner, repo);
      setStartOn(details.default_branch);
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      {startOn ? (
        <RunWorkflow
          remote={remote}
          branches={branches}
          initialBranch={startOn}
          onCancel={() => setStartOn(null)}
          onStarted={(name) => {
            setStartOn(null);
            toast.success(`Started ${name}. It appears here in a moment.`);
            if (page !== 1) {
              setRuns([]);
              setSelected(null);
              setPage(1);
            }
            setStarted((value) => value + 1);
          }}
        />
      ) : (
        <div className="pr-toolbar issue-toolbar">
          <span>Recent runs</span>
          <button className="primary" disabled={opening} onClick={() => void openForm()}>
            {opening ? <Spinner size={14} /> : <Play size={14} />} Run workflow
          </button>
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          <button onClick={onSettings}>GitHub settings</button>
        </div>
      )}
      {loading && !runs.length && (
        <p className="subtle-empty loading-message">Loading workflow runs…</p>
      )}
      {runs.map((run) => {
        const open = selected === run.id;
        return (
          <ItemCard
            key={run.id}
            icon={<StateIcon item={run} size={15} />}
            title={run.display_title}
            open={open}
            onToggle={() => setSelected(open ? null : run.id)}
            meta={
              // One line: a long branch name is shortened, and shown whole on hover.
              <span className="run-meta">
                <span className="run-name">{run.name ?? 'Workflow'}</span>
                <span>&nbsp;#{run.run_number} ·&nbsp;</span>
                <span className="run-branch" data-tooltip={run.head_branch ?? run.event}>
                  {run.head_branch ?? run.event}
                </span>
                <span>
                  &nbsp;· <DateText value={run.created_at} />
                </span>
              </span>
            }
            aside={
              <span className={`run-label ${progressState(run)}`}>
                {progressLabel(run)}
                {run.status === 'in_progress' && run.run_started_at && (
                  <span className="job-time live run-time">
                    {jobDuration({ started_at: run.run_started_at }, now)}
                  </span>
                )}
              </span>
            }
          >
            <RunDetail
              remote={remote}
              run={run}
              generation={generation + poll}
              onError={onError}
              // GitHub takes a moment to report the new state; polling then follows it.
              onStarted={() =>
                setRuns((list) =>
                  list.map((item) =>
                    item.id === run.id ? { ...item, status: 'queued', conclusion: null } : item,
                  ),
                )
              }
            />
          </ItemCard>
        );
      })}
      {!loading && !error && !runs.length && <p className="subtle-empty">No workflow runs.</p>}
      <Pagination
        page={page}
        more={more}
        loading={loading}
        onPage={(next) => {
          setRuns([]);
          setSelected(null);
          setPage(next);
        }}
      />
    </>
  );
}

function RunDetail({
  remote,
  run,
  generation,
  onError,
  onStarted,
}: {
  remote: GitHubRemote;
  run: WorkflowRun;
  generation: number;
  onError: (message: string) => void;
  onStarted: () => void;
}) {
  const [jobs, setJobs] = useState<WorkflowJob[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  useGrowth(`${!!jobs || !!error}`);
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState<number | null>(null);
  // Counts quicker checks while a running job's steps are being followed.
  const [follow, setFollow] = useState(0);
  const mutes = useMutedWorkflows();
  const toast = useToast();
  const { owner, repo } = remote;
  useEffect(() => {
    let current = true;
    void api
      .github<{ total_count: number; jobs: WorkflowJob[] }>('run_jobs', 1, owner, repo, run.id)
      .then((result) => {
        if (!current) return;
        setJobs(result.jobs);
        setTotal(result.total_count);
        setError('');
      })
      .catch((error) => current && setError(errorMessage(error)));
    return () => {
      current = false;
    };
  }, [owner, repo, run.id, generation, follow]);

  const logJob = jobs?.find((job) => job.id === log) ?? null;
  const following = !!logJob && logJob.status !== 'completed';
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => {
      if (!document.hidden) setFollow((value) => value + 1);
    }, FOLLOW);
    return () => clearInterval(timer);
  }, [following]);
  const now = useNow(!!jobs?.some(running));

  async function send(key: string, request: RunAction, message: string) {
    setBusy(key);
    try {
      await api.githubRun(owner, repo, request);
      toast.success(message);
      if (request.action !== 'cancel') onStarted();
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setBusy('');
    }
  }

  const finished = run.status === 'completed';
  const failed = progressState(run) === 'failure';
  const workflow = run.name && { repo: `${owner}/${repo}`, workflow: run.name };
  const muted = !!workflow && isMuted(mutes, workflow);
  return (
    <div className="pr-detail" aria-label={`Workflow run ${run.run_number}`}>
      <div className="section-heading">Jobs {jobs && <b>{total}</b>}</div>
      {error && <div className="notice error">{error}</div>}
      {!jobs && !error && <p className="subtle-empty loading-message">Loading jobs…</p>}
      <ul className="run-jobs" aria-label="Jobs">
        {jobs?.map((job) => {
          const problems = (job.steps ?? []).filter((step) => progressState(step) === 'failure');
          return (
            <li key={job.id}>
              <div className="run-job">
                <StateIcon item={job} />
                <span className="check-name" data-tooltip={job.name}>
                  {job.name}
                </span>
                {jobDuration(job, now) && (
                  <span className={`job-time${running(job) ? ' live' : ''}`}>
                    {jobDuration(job, now)}
                  </span>
                )}
                {finished && progressState(job) === 'failure' && (
                  <button
                    aria-label={`Re-run ${job.name}`}
                    data-tooltip="Re-run this job and the jobs that depend on it"
                    disabled={!!busy}
                    onClick={() =>
                      void send(
                        `job-${job.id}`,
                        { action: 'rerun_job', job: job.id },
                        `Re-running ${job.name}.`,
                      )
                    }
                  >
                    {busy === `job-${job.id}` ? <Spinner size={12} /> : <RotateCw size={12} />}
                  </button>
                )}
                <button
                  aria-label={`Log of ${job.name}`}
                  data-tooltip={
                    job.status === 'completed'
                      ? 'View log'
                      : job.started_at
                        ? 'Follow this job as it runs'
                        : 'The log is available when the job starts'
                  }
                  disabled={job.status !== 'completed' && !job.started_at}
                  onClick={() => setLog(job.id)}
                >
                  <ScrollText size={12} />
                </button>
              </div>
              {problems.map((step) => (
                <small key={step.number}>Failed at: {step.name}</small>
              ))}
            </li>
          );
        })}
      </ul>
      {jobs && total > jobs.length && (
        <p className="subtle-empty">
          Showing the first {jobs.length} jobs. Open the run on GitHub for the rest.
        </p>
      )}
      <div className="button-row pr-actions run-actions">
        {/* What changes the run, then what is always there, so each keeps its place. */}
        <div>
          {finished && failed && (
            <button
              className="tint-amber"
              disabled={!!busy}
              onClick={() =>
                void send(
                  'failed',
                  { action: 'rerun_failed', run: run.id },
                  'Re-running the failed jobs.',
                )
              }
            >
              {busy === 'failed' ? <Spinner size={13} /> : <RotateCw size={13} />} Re-run failed
              jobs
            </button>
          )}
          {finished ? (
            <button
              className="tint-amber"
              disabled={!!busy}
              onClick={() =>
                void send('all', { action: 'rerun', run: run.id }, 'Re-running all jobs.')
              }
            >
              {busy === 'all' ? <Spinner size={13} /> : <RotateCw size={13} />} Re-run all jobs
            </button>
          ) : (
            <button
              className="tint-red"
              disabled={!!busy}
              onClick={() =>
                void send(
                  'cancel',
                  { action: 'cancel', run: run.id },
                  'Asked GitHub to cancel the run.',
                )
              }
            >
              {busy === 'cancel' ? <Spinner size={13} /> : <CircleX size={13} />} Cancel run
            </button>
          )}
        </div>
        <div>
          {workflow && (
            <button
              className="tint-accent"
              data-tooltip={
                muted
                  ? `Notify me again when ${run.name} finishes`
                  : `Stop notifying me when ${run.name} finishes in this repository`
              }
              onClick={() => toggleMute(workflow)}
            >
              {muted ? <Bell size={13} /> : <BellOff size={13} />}{' '}
              {muted ? 'Unmute workflow' : 'Mute workflow'}
            </button>
          )}
          <button
            className="tint-accent"
            onClick={() =>
              void api.openUrl(run.html_url).catch((error) => onError(errorMessage(error)))
            }
          >
            <ExternalLink size={13} /> Open on GitHub
          </button>
        </div>
      </div>
      {logJob && <JobLogDialog remote={remote} job={logJob} onClose={() => setLog(null)} />}
    </div>
  );
}

function JobLogDialog({
  remote,
  job,
  onClose,
}: {
  remote: GitHubRemote;
  job: WorkflowJob;
  onClose: () => void;
}) {
  const [log, setLog] = useState<JobLog | null>(null);
  const [error, setError] = useState('');
  const toast = useToast();
  const content = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => (log ? logLines(log.text) : []), [log]);
  const errors = lines.filter((line) => line.kind === 'error').length;
  const finished = job.status === 'completed';
  useEffect(() => {
    // GitHub has the log once the job is done; until then its steps are followed.
    if (!finished) return;
    let current = true;
    setError('');
    void api
      .githubJobLog(remote.owner, remote.repo, job.id)
      .then((result) => current && setLog(result))
      .catch((error) => current && setError(errorMessage(error)));
    return () => {
      current = false;
    };
  }, [remote.owner, remote.repo, job.id, finished]);
  // Open at the first error, or at the end, where a log says how it went.
  useEffect(() => {
    const node = content.current;
    if (!node || !lines.length) return;
    const first = node.querySelector('.log-error');
    if (first) first.scrollIntoView({ block: 'center' });
    else node.scrollTop = node.scrollHeight;
  }, [lines]);

  return (
    <Modal title={`Log: ${job.name}`} className="log-dialog" onClose={onClose}>
      {!finished ? (
        <LiveSteps job={job} />
      ) : error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : !log ? (
        <p className="subtle-empty loading-message" role="status">
          <Spinner /> Loading log…
        </p>
      ) : (
        <>
          <div className="log-toolbar">
            <span>
              {errors ? `${errors} ${errors === 1 ? 'error' : 'errors'}` : 'No errors reported'}
              {log.truncated && ' · showing the end of a long log'}
            </span>
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(lines.map((line) => line.text).join('\n'))
                  .then(() => showCopied('Copied the log.') || toast.success('Copied the log.'))
                  .catch((error) => setError(errorMessage(error)))
              }
            >
              <Copy size={13} /> Copy log
            </button>
          </div>
          <div className="log-lines" ref={content} role="region" aria-label="Job log" tabIndex={0}>
            {lines.length ? (
              lines.map((line, index) => <LogRow key={index} line={line} />)
            ) : (
              <p className="subtle-empty">This log is empty.</p>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

/** A running job's steps as GitHub reports them, with the current one's time counting. */
function LiveSteps({ job }: { job: WorkflowJob }) {
  const steps = job.steps ?? [];
  const now = useNow(running(job));
  return (
    <div className="log-live" role="status" aria-label="Job progress">
      <div className="log-toolbar">
        <span>
          Running for <span className="job-time live">{jobDuration(job, now) || '0s'}</span>
        </span>
      </div>
      {steps.length ? (
        <ol className="live-steps" aria-label="Steps">
          {steps.map((step: WorkflowStep) => (
            <li key={step.number} className={running(step) ? 'current' : undefined}>
              <StateIcon item={step} />
              <span className="check-name">{step.name}</span>
              {jobDuration(step, now) && (
                <span className={`job-time${running(step) ? ' live' : ''}`}>
                  {jobDuration(step, now)}
                </span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="subtle-empty">Waiting for GitHub to report the job's steps…</p>
      )}
      <p className="subtle-empty">
        GitHub shares a job's full log once it finishes. It opens here then.
      </p>
    </div>
  );
}

/** GitHub's words before an annotation, which its log view shows in the line's colour. */
const PREFIXES: Partial<Record<LogLine['kind'], string>> = {
  error: 'Error: ',
  warning: 'Warning: ',
  notice: 'Notice: ',
};

/** One log line, coloured as the tool printed it. Text only: nothing is parsed as HTML. */
function LogRow({ line }: { line: LogLine }) {
  return (
    <div className={`log-${line.kind}`}>
      {PREFIXES[line.kind] && <span className="log-prefix">{PREFIXES[line.kind]}</span>}
      {line.spans
        ? line.spans.map((span, index) => <LogText key={index} span={span} />)
        : line.text}
      {!line.text && !PREFIXES[line.kind] && ' '}
    </div>
  );
}

function LogText({ span }: { span: LogSpan }) {
  const classes = [
    typeof span.fg === 'number' && `ansi-fg-${span.fg}`,
    typeof span.bg === 'number' && `ansi-bg-${span.bg}`,
    span.bold && 'ansi-bold',
    span.dim && 'ansi-dim',
    span.italic && 'ansi-italic',
    span.underline && 'ansi-underline',
  ].filter(Boolean);
  const style = {
    color: typeof span.fg === 'string' ? span.fg : undefined,
    background: typeof span.bg === 'string' ? span.bg : undefined,
  };
  return (
    <span className={classes.join(' ') || undefined} style={style}>
      {span.text}
    </span>
  );
}
