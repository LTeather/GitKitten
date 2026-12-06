import { describe, expect, it } from 'vitest';
import { inputValues, missingInput, workflowInputs } from './workflowInputs';

describe('workflow inputs', () => {
  it('finds whether a workflow can be started by hand', () => {
    expect(workflowInputs('on: workflow_dispatch')).toEqual([]);
    expect(workflowInputs('on: [push, workflow_dispatch]')).toEqual([]);
    expect(workflowInputs('on:\n  push:\n  workflow_dispatch:\n')).toEqual([]);
    expect(workflowInputs('"on":\n  workflow_dispatch: {}\n')).toEqual([]);
    for (const source of ['on: push', 'on: [push]', 'on:\n  push:\n', 'name: CI', '', 'a: [', '3'])
      expect(workflowInputs(source)).toBeNull();
  });

  const source = `
on:
  workflow_dispatch:
    inputs:
      gate:
        description: Gate to open
        required: true
      count: { type: number, default: 3 }
      dry: { type: boolean, default: true }
      level: { type: choice, options: [low, high], default: high }
      place: { type: environment }
      bare:
`;
  it('reads each input with its type and default', () => {
    const inputs = workflowInputs(source)!;
    expect(inputs.map((input) => [input.name, input.type, input.default])).toEqual([
      ['gate', 'text', ''],
      ['count', 'number', '3'],
      ['dry', 'boolean', 'true'],
      ['level', 'choice', 'high'],
      ['place', 'text', ''],
      ['bare', 'text', ''],
    ]);
    expect(inputs[0]).toMatchObject({ description: 'Gate to open', required: true });
  });

  it('sends chosen values and defaults, and requires required ones', () => {
    const inputs = workflowInputs(source)!;
    expect(missingInput(inputs, {})).toBe(true);
    expect(missingInput(inputs, { gate: 'B7' })).toBe(false);
    expect(inputValues(inputs, { gate: 'B7', dry: 'false', count: '' })).toEqual({
      gate: 'B7',
      dry: 'false',
      level: 'high',
    });
  });
});
