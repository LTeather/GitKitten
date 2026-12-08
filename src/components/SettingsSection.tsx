import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useFold } from '../hooks/useFold';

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
  const [unfolded, setUnfolded] = useState(open);
  const { ref, shown } = useFold<HTMLDivElement>(unfolded);
  return (
    <details className={`settings-collapsible${unfolded ? ' unfolded' : ''}`} open={shown}>
      <summary
        aria-expanded={unfolded}
        onClick={(event) => {
          // The browser would hide the content before it has folded away.
          event.preventDefault();
          setUnfolded(!unfolded);
        }}
      >
        <h3>
          {icon}
          {title}
        </h3>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div
        ref={ref}
        className="settings-collapsible-body fold"
        inert={!unfolded}
        role={label ? 'region' : undefined}
        aria-label={label}
      >
        {children}
      </div>
    </details>
  );
}
