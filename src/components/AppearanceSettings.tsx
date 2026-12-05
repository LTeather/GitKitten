import { SettingsSection } from './SettingsSection';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Appearance } from '../types';
import { accentPresets } from '../appearance';
import { Check, ChevronDown, Monitor, Moon, Sun } from 'lucide-react';

type Choice = { value: string; label: string; icon: ReactNode };
function AppearancePicker({
  label,
  value,
  choices,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  choices: Choice[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const selected = choices.find((choice) => choice.value === value)!;
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === 'Tab') setOpen(false);
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...menu.current!.querySelectorAll<HTMLButtonElement>('button')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      ]?.focus();
    }
  }
  return (
    <div className="appearance-picker" ref={root}>
      <button
        ref={trigger}
        className="appearance-trigger"
        aria-label={`${label}: ${selected.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {selected.icon}
        <span>{selected.label}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="appearance-menu"
          role="menu"
          aria-label={label}
          ref={menu}
          onKeyDown={keydown}
        >
          {choices.map((choice) => (
            <button
              key={choice.value}
              role="menuitemradio"
              aria-checked={value === choice.value}
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
                onChange(choice.value);
              }}
            >
              {choice.icon}
              <span>{choice.label}</span>
              {value === choice.value && <Check size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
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
    <SettingsSection title="Appearance" open label="Appearance">
      <div className="appearance-row">
        <div>
          <span className="appearance-label">Theme</span>
          <p>Choose light, dark or follow your system.</p>
        </div>
        <AppearancePicker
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
        <AppearancePicker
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
      <small role="status">{status || 'Appearance changes save automatically.'}</small>
    </SettingsSection>
  );
}
