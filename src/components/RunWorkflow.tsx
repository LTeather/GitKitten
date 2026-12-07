import { useEffect, useState, type FormEvent } from 'react';
import { Play } from 'lucide-react';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import { errorMessage } from '../types';
import {
  inputValues,
  missingInput,
  workflowInputs,
  type Workflow,
  type WorkflowInput,
} from '../workflowInputs';
import { ChoicePicker } from './ChoicePicker';
import { Spinner } from './Spinner';

interface Startable {
  workflow: Workflow;
  inputs: WorkflowInput[];
}

/** Each workflow's file is read, so only so many are looked at. */
const MAX_WORKFLOWS = 50;

async function startable(remote: GitHubRemote, branch: string) {
  const { owner, repo } = remote;
  const { workflows } = await api.github<{ workflows: Workflow[] }>('workflows', 1, owner, repo);
  // GitHub's own workflows, such as Pages, have no file to start.
  const own = workflows.filter(
    (item) => item.state === 'active' && item.path.startsWith('.github/workflows/'),
  );
  const read = await Promise.all(
    own.slice(0, MAX_WORKFLOWS).map(async (workflow) => {
      const file = await api.githubWorkflowFile(owner, repo, workflow.path, branch);
      const inputs = file === null ? null : workflowInputs(file);
      return inputs && { workflow, inputs };
    }),
  );
  return {
    items: read.filter((item): item is Startable => !!item),
    more: own.length > MAX_WORKFLOWS,
  };
}

/** Start a workflow by hand, with the inputs its file asks for. */
export function RunWorkflow({
  remote,
  branches,
  initialBranch,
  onStarted,
  onCancel,
}: {
  remote: GitHubRemote;
  /** Branches on GitHub. */
  branches: string[];
  initialBranch: string;
  onStarted: (name: string) => void;
  onCancel: () => void;
}) {
  const [branch, setBranch] = useState(initialBranch);
  const [found, setFound] = useState<{ items: Startable[]; more: boolean } | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setFound(null);
    setError('');
    void startable(remote, branch)
      .then((result) => current && setFound(result))
      .catch((error) => current && setError(errorMessage(error)));
    return () => {
      current = false;
    };
    // `remote` is a new object after each refresh; its names are what matter.
  }, [remote.owner, remote.repo, branch]);

  const item = found?.items.find(({ workflow }) => workflow.id === chosen) ?? found?.items[0];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!item || busy || missingInput(item.inputs, values)) return;
    setBusy(true);
    setError('');
    try {
      await api.githubRun(remote.owner, remote.repo, {
        action: 'dispatch',
        workflow: item.workflow.id,
        branch,
        inputs: inputValues(item.inputs, values),
      });
      onStarted(item.workflow.name);
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <form
      className="github-card pr-form"
      aria-label="Run workflow"
      onSubmit={(event) => void submit(event)}
    >
      <strong>
        <Play size={14} /> Run workflow
      </strong>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      <label>
        Branch
        <ChoicePicker
          label="Workflow branch"
          value={branch}
          disabled={busy}
          onChange={setBranch}
          choices={[...new Set([initialBranch, ...branches])].map((name) => ({
            value: name,
            label: name,
          }))}
        />
      </label>
      {!found && !error && (
        <p className="loading-message" role="status">
          <Spinner size={12} /> Loading workflows…
        </p>
      )}
      {found && !item && (
        <p>
          No workflow on this branch can be started by hand. Add <code>workflow_dispatch</code> to a
          workflow&apos;s triggers to allow it.
        </p>
      )}
      {item && (
        <label>
          Workflow
          <ChoicePicker
            label="Workflow"
            value={String(item.workflow.id)}
            disabled={busy}
            onChange={(id) => {
              setChosen(Number(id));
              setValues({});
            }}
            choices={found!.items.map(({ workflow }) => ({
              value: String(workflow.id),
              label: workflow.name,
            }))}
          />
        </label>
      )}
      {found?.more && <p>Only the first {MAX_WORKFLOWS} workflows were checked.</p>}
      {item?.inputs.map((input) => {
        const label = input.description || input.name;
        const value = values[input.name] ?? input.default;
        const change = (next: string) => setValues((all) => ({ ...all, [input.name]: next }));
        if (input.type === 'boolean')
          return (
            <label className="pr-draft" key={input.name}>
              <input
                type="checkbox"
                checked={value === 'true'}
                disabled={busy}
                onChange={(event) => change(String(event.target.checked))}
              />
              {label}
            </label>
          );
        return (
          <label key={input.name}>
            {label}
            {input.required && ' (required)'}
            {input.type === 'choice' ? (
              <ChoicePicker
                label={label}
                value={value}
                disabled={busy}
                onChange={change}
                choices={input.options.map((option) => ({ value: option, label: option }))}
              />
            ) : (
              <input
                type={input.type}
                step="any"
                required={input.required}
                value={value}
                disabled={busy}
                onChange={(event) => change(event.target.value)}
              />
            )}
          </label>
        );
      })}
      <div className="button-row">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !item || missingInput(item.inputs, values)}>
          {busy && <Spinner />}
          {busy ? 'Starting…' : 'Run workflow'}
        </button>
      </div>
    </form>
  );
}
