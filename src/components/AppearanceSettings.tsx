import { ChoicePicker } from './ChoicePicker';
import { SettingsSection } from './SettingsSection';
import { Palette } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Appearance } from '../types';
import { accentPresets, useReducedMotion, ZOOMS } from '../appearance';
import { codeSizes, DEFAULT_CODE_SIZE } from '../codeDisplay';
import { Monitor, Moon, Sun } from 'lucide-react';

interface Props {
  appearance: Appearance;
  onSave: (appearance: Appearance) => Promise<void>;
  onError: (message: string) => void;
}
export function AppearanceSettings({ appearance, onSave, onError }: Props) {
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(false);
  const [hex, setHex] = useState(appearance.accentColor);
  const [status, setStatus] = useState('');
  const reducedMotion = useReducedMotion(appearance);
  const name = accentPresets.find(([, value]) => value === appearance.accentColor)?.[0] ?? 'Custom';
  useEffect(() => setHex(appearance.accentColor), [appearance.accentColor]);
  async function save(next: Appearance) {
    setBusy(true);
    setStatus('Saving appearance…');
    try {
      await onSave(next);
      setStatus('Appearance saved.');
    } catch (error) {
      setHex(appearance.accentColor);
      setStatus('Appearance could not be saved.');
      onError(
        typeof error === 'object' && error && 'message' in error
          ? String(error.message)
          : String(error),
      );
    } finally {
      setBusy(false);
    }
  }
  function commitHex(value: string) {
    if (/^#[\da-f]{6}$/i.test(value) && value.toLowerCase() !== appearance.accentColor)
      void save({ ...appearance, accentColor: value.toLowerCase() });
  }
  return (
    <SettingsSection
      title="Appearance"
      icon={<Palette size={17} aria-hidden="true" />}
      open
      label="Appearance"
    >
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Theme</span>
          <p>Choose light, dark or follow your system.</p>
        </div>
        <ChoicePicker
          label="Theme"
          value={appearance.theme}
          disabled={busy}
          choices={[
            { value: 'system', label: 'System', icon: <Monitor size={14} aria-hidden="true" /> },
            { value: 'light', label: 'Light', icon: <Sun size={14} aria-hidden="true" /> },
            { value: 'dark', label: 'Dark', icon: <Moon size={14} aria-hidden="true" /> },
          ]}
          onChange={(theme) => void save({ ...appearance, theme: theme as Appearance['theme'] })}
        />
      </div>
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Accent</span>
          <p>Set the colour for highlights and selected controls.</p>
        </div>
        <ChoicePicker
          label="Accent colour"
          value={name}
          disabled={busy}
          choices={[
            ...accentPresets.map(([label, color]) => ({
              value: label,
              label,
              icon: <span className="accent-dot" style={{ background: color }} />,
            })),
            {
              value: 'Custom',
              label: 'Custom',
              icon: <span className="accent-dot" style={{ background: appearance.accentColor }} />,
            },
          ]}
          onChange={(label) => {
            const color = accentPresets.find(([name]) => name === label)?.[1];
            setCustom(!color);
            if (color) void save({ ...appearance, accentColor: color });
          }}
        />
      </div>
      {(custom || name === 'Custom') && (
        <div className="custom-accent">
          <label htmlFor="custom-accent">Custom accent colour</label>
          <div className="custom-accent-inputs">
            <input
              type="color"
              aria-label="Pick custom accent colour"
              value={appearance.accentColor}
              disabled={busy}
              onChange={(event) => {
                setHex(event.target.value);
                commitHex(event.target.value);
              }}
            />
            <input
              id="custom-accent"
              value={hex}
              disabled={busy}
              maxLength={7}
              spellCheck={false}
              aria-invalid={!/^#[\da-f]{6}$/i.test(hex)}
              aria-describedby="accent-help"
              onChange={(event) => {
                setHex(event.target.value);
                commitHex(event.target.value);
              }}
            />
          </div>
          <small id="accent-help">Use a six-digit hex colour, such as #ad98ff.</small>
        </div>
      )}
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Interface size</span>
          <p>Zoom the whole window. Ctrl or ⌘ with + and − changes it too.</p>
        </div>
        <ChoicePicker
          label="Interface size"
          value={String(appearance.zoom ?? 100)}
          disabled={busy}
          choices={ZOOMS.map((zoom) => ({
            value: String(zoom),
            label: zoom === 100 ? '100% (default)' : `${zoom}%`,
          }))}
          onChange={(zoom) => void save({ ...appearance, zoom: Number(zoom) })}
        />
      </div>
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Density</span>
          <p>Compact fits more commits, files and branches on screen.</p>
        </div>
        <ChoicePicker
          label="Density"
          value={appearance.density ?? 'comfortable'}
          disabled={busy}
          choices={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
          onChange={(density) =>
            void save({ ...appearance, density: density as Appearance['density'] })
          }
        />
      </div>
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Diff text size</span>
          <p>Set the size of code in diffs.</p>
        </div>
        <ChoicePicker
          label="Diff text size"
          value={String(appearance.codeSize ?? DEFAULT_CODE_SIZE)}
          disabled={busy}
          choices={codeSizes.map(([size, label]) => ({ value: String(size), label }))}
          onChange={(size) => void save({ ...appearance, codeSize: Number(size) })}
        />
      </div>
      <label className="appearance-row notification-row motion-row">
        <span>
          <span className="appearance-label">Wrap long lines</span>
          <small>Break long lines in diffs instead of scrolling sideways.</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label="Wrap long lines"
          checked={!!appearance.wrapLines}
          disabled={busy}
          onChange={(event) => void save({ ...appearance, wrapLines: event.target.checked })}
        />
      </label>
      <label className="appearance-row notification-row motion-row">
        <span>
          <span className="appearance-label">Reduced motion</span>
          <small>Turn off animations. Follows your system until you change it.</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label="Reduced motion"
          checked={reducedMotion}
          disabled={busy}
          onChange={(event) => void save({ ...appearance, reducedMotion: event.target.checked })}
        />
      </label>
      <small className="appearance-status" role="status">
        {status}
      </small>
    </SettingsSection>
  );
}
