import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { api } from './api';
import { recordActivity } from './activity';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock('./activity', () => ({ recordActivity: vi.fn() }));

it('fetches remote status without recording background work as user activity', async () => {
  const result = { ahead: 2, behind: 1 };
  vi.mocked(invoke).mockResolvedValue(result);
  await expect(api.remoteStatus('/projects/cat', true)).resolves.toEqual(result);
  expect(invoke).toHaveBeenCalledWith('remote_status', { path: '/projects/cat', fetch: true });
  expect(recordActivity).not.toHaveBeenCalled();
});
