import { useMemo, useRef, type CSSProperties } from 'react';
import { useDeparture } from '../hooks/useDeparture';
import { useNewKeys } from '../hooks/useNewKeys';
import { UserAvatar } from './UserAvatar';

const shrink = () => ({
  leave: () => ({
    keyframes: [{}, { opacity: 0, scale: '0.6' }],
    duration: 180,
    delay: 0,
  }),
});

/** Labels or names as chips, with a label's own GitHub colour when it has one. */
export function LabelChips({
  names,
  colors = {},
  avatars,
  title,
}: {
  names: string[];
  /** Six hexadecimal digits by name, as GitHub sends them. */
  colors?: Record<string, string>;
  /** Pictures by login, when these are people. */
  avatars?: Record<string, string>;
  title: string;
}) {
  // Chips added pop in, and those taken away shrink where they were.
  const list = useRef<HTMLUListElement>(null);
  // The same names in a new array are no change.
  const joined = names.join('\0');
  const keys = useMemo(() => (joined ? joined.split('\0') : []), [joined]);
  const fresh = useNewKeys(keys, title);
  useDeparture(list, keys, title, shrink);
  return (
    <ul ref={list} className={`issue-labels${avatars ? ' people' : ''}`} aria-label={title}>
      {names.map((name) => {
        const color = /^[0-9a-f]{6}$/i.test(colors[name] ?? '') ? `#${colors[name]}` : null;
        return (
          <li
            key={name}
            data-slide={name}
            className={
              [color && 'coloured', fresh.has(name) && 'popped'].filter(Boolean).join(' ') ||
              undefined
            }
            style={color ? ({ '--label': color } as CSSProperties) : undefined}
          >
            {avatars && <UserAvatar login={name} url={avatars[name]} />}
            {name}
          </li>
        );
      })}
    </ul>
  );
}
