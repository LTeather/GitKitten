import { useState } from 'react';
import { Bell } from 'lucide-react';
import { toggleMute, useMutedWorkflows } from '../mutes';
import { errorMessage, type Settings } from '../types';
import { SettingsSection } from './SettingsSection';

export type NotificationChoices = Pick<
  Settings,
  | 'notifications'
  | 'notifyReviews'
  | 'notifyChecks'
  | 'notifyActions'
  | 'notifyActionSuccesses'
  | 'notifyActionFailures'
>;

const ROWS = [
  {
    key: 'notifications',
    label: 'Show notifications',
    detail: 'In the app when it is in front, on your desktop otherwise.',
  },
  { key: 'notifyReviews', label: 'Review requests', detail: 'When someone asks you for a review.' },
  {
    key: 'notifyChecks',
    label: 'Failed checks',
    detail: 'When checks fail on your pull requests.',
  },
  {
    key: 'notifyActions',
    label: 'Finished actions',
    detail: 'When a workflow you started succeeds or fails.',
  },
  {
    key: 'notifyActionSuccesses',
    label: 'Successful actions',
    detail: 'When one of them succeeds.',
    parent: 'notifyActions',
  },
  {
    key: 'notifyActionFailures',
    label: 'Failed actions',
    detail: 'When one of them fails.',
    parent: 'notifyActions',
  },
] satisfies {
  key: keyof NotificationChoices;
  label: string;
  detail: string;
  /** The switch this one narrows down. */
  parent?: keyof NotificationChoices;
}[];

/** Turns desktop notifications on or off, each change saving at once. */
export function NotificationSettings({
  settings,
  onSave,
  onError,
}: {
  settings: Settings;
  onSave: (change: NotificationChoices) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const muted = useMutedWorkflows();
  const on = settings.notifications !== false;
  const run = (task: Promise<void>) => {
    setBusy(true);
    void task.catch((error) => onError(errorMessage(error))).finally(() => setBusy(false));
  };
  return (
    <SettingsSection title="Notifications" icon={<Bell size={17} aria-hidden="true" />}>
      {ROWS.map(({ key, label, detail, parent }) => {
        const locked = key !== 'notifications' && (!on || (!!parent && settings[parent] === false));
        return (
          <label className={`appearance-row notification-row${parent ? ' nested' : ''}`} key={key}>
            <span>
              <span className="appearance-label">{label}</span>
              <small>{detail}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              aria-label={label}
              checked={!locked && settings[key] !== false}
              disabled={busy || locked}
              onChange={(event) => run(onSave({ [key]: event.target.checked }))}
            />
          </label>
        );
      })}
      <div className="muted-workflows">
        <span className="appearance-label">Muted workflows</span>
        {muted.length ? (
          <ul aria-label="Muted workflows">
            {muted.map((item) => (
              <li key={`${item.repo}\n${item.workflow}`}>
                <span>
                  {item.workflow}
                  <small>{item.repo}</small>
                </span>
                <button
                  aria-label={`Unmute ${item.workflow} in ${item.repo}`}
                  onClick={() => toggleMute(item)}
                >
                  Unmute
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <small>To mute a workflow, open one of its runs in the Actions tab.</small>
        )}
      </div>
    </SettingsSection>
  );
}
