// What a workflow file says about starting it by hand (`workflow_dispatch`).
import { parse } from 'yaml';

export interface Workflow {
  id: number;
  name: string;
  path: string;
  state: string;
}
export interface WorkflowInput {
  name: string;
  description: string;
  required: boolean;
  type: 'text' | 'number' | 'boolean' | 'choice';
  options: string[];
  default: string;
}

const isMap = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown) =>
  ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';

/** The inputs to ask for, or null when the workflow cannot be started by hand. */
export function workflowInputs(source: string): WorkflowInput[] | null {
  let file: unknown;
  try {
    file = parse(source, { logLevel: 'silent' });
  } catch {
    return null;
  }
  if (!isMap(file)) return null;
  const { on } = file;
  if (on === 'workflow_dispatch') return [];
  if (Array.isArray(on)) return on.includes('workflow_dispatch') ? [] : null;
  if (!isMap(on) || !('workflow_dispatch' in on)) return null;
  const trigger = on.workflow_dispatch;
  const inputs = isMap(trigger) && isMap(trigger.inputs) ? trigger.inputs : {};
  return Object.entries(inputs).map(([name, value]) => {
    const input = isMap(value) ? value : {};
    const options = Array.isArray(input.options) ? input.options.map(text).filter(Boolean) : [];
    const type =
      input.type === 'boolean' || input.type === 'number'
        ? input.type
        : input.type === 'choice' && options.length
          ? 'choice'
          : 'text';
    const preset = text(input.default);
    return {
      name,
      description: text(input.description),
      required: input.required === true,
      type,
      options,
      default:
        type === 'boolean'
          ? String(preset === 'true')
          : type === 'choice' && !options.includes(preset)
            ? options[0]
            : preset,
    };
  });
}

/** The values to send. A cleared default is sent as empty; numbers have no empty value. */
export function inputValues(inputs: WorkflowInput[], values: Record<string, string>) {
  return Object.fromEntries(
    inputs
      .filter(
        (input) =>
          (values[input.name] ?? input.default) !== '' ||
          (input.default !== '' && input.type !== 'number'),
      )
      .map((input) => [input.name, values[input.name] ?? input.default]),
  );
}
export const missingInput = (inputs: WorkflowInput[], values: Record<string, string>) =>
  inputs.some((input) => input.required && !(values[input.name] ?? input.default).trim());
