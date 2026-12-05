import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A settings section that folds away; its heading row toggles it. */
export function SettingsSection({
  title,
  icon,
  open = false,
  label,
  children,
}: {
  title: string;
  icon?: ReactNode;
  /** Whether it starts open. */
  open?: boolean;
  /** Names the content as a region, for sections that are landmarks. */
  label?: string;
  children: ReactNode;
}) {
  // `open` only sets where it starts: afterwards the user decides, and signing
  // in or fixing Git does not fold a section away mid-task.
  const [initiallyOpen] = useState(open);
  return (
    <details className="settings-collapsible" open={initiallyOpen}>
      <summary>
        <h3>
          {icon}
          {title}
        </h3>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div
        className="settings-collapsible-body"
        role={label ? 'region' : undefined}
        aria-label={label}
      >
        {children}
      </div>
    </details>
  );
}
