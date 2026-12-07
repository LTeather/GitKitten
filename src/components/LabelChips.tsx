import type { CSSProperties } from 'react';

/** Labels or names as chips, with a label's own GitHub colour when it has one. */
export function LabelChips({
  names,
  colors = {},
  title,
}: {
  names: string[];
  /** Six hexadecimal digits by name, as GitHub sends them. */
  colors?: Record<string, string>;
  title: string;
}) {
  return (
    <ul className="issue-labels" aria-label={title}>
      {names.map((name) => {
        const color = /^[0-9a-f]{6}$/i.test(colors[name] ?? '') ? `#${colors[name]}` : null;
        return (
          <li
            key={name}
            className={color ? 'coloured' : undefined}
            style={color ? ({ '--label': color } as CSSProperties) : undefined}
          >
            {name}
          </li>
        );
      })}
    </ul>
  );
}
