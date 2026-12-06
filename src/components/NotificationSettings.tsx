import { useState } from 'react';
import { Bell } from 'lucide-react';
import { errorMessage, type Settings } from '../types';
import { SettingsSection } from './SettingsSection';

export type NotificationChoices = Pick<
  Settings,
  'notifications' | 'notifyReviews' | 'notifyChecks' | 'notifyActions'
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
] as const;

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
  const on = settings.notifications !== false;
  const run = (task: Promise<void>) => {
    setBusy(true);
    void task.catch((error) => onError(errorMessage(error))).finally(() => setBusy(false));
  };
  return (
    <SettingsSection title="Notifications" icon={<Bell size={17} aria-hidden="true" />}>
      {ROWS.map(({ key, label, detail }) => {
        const locked = key !== 'notifications' && !on;
        return (
          <label className="appearance-row notification-row" key={key}>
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
      <small>Checked regularly while GitKitten is running.</small>
    </SettingsSection>
  );
}
