import type { Settings } from './types';

/** All settings writes use the latest committed state and a single queue. */
export class SettingsStore {
  private tail = Promise.resolve();
  constructor(
    private current: Settings,
    private save: (settings: Settings) => Promise<void>,
    private changed: (settings: Settings) => void,
  ) {}
  load(settings: Settings) {
    this.current = settings;
  }
  update(patch: Partial<Settings>) {
    const task = this.tail.then(async () => {
      const next = { ...this.current, ...patch };
      if (!next.gitExecutable.trim()) next.gitExecutable = 'git';
      await this.save(next);
      this.current = next;
      this.changed(next);
    });
    this.tail = task.catch(() => {});
    return task;
  }
}
