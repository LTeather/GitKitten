import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SmilePlus } from 'lucide-react';
import { reactions, type Reaction, type ReactionCounts, type Subject } from '../comments';
import { ConversationContext } from '../hooks/useTalk';
import { useBrief } from '../hooks/useBrief';

/** Emoji reactions to a description or comment, and a button to add one. */
export function Reactions({
  subject,
  id,
  counts,
  onCounts,
}: {
  subject: Subject;
  id: number;
  counts?: ReactionCounts;
  /** For lists that keep the counts themselves. */
  onCounts?: (counts: ReactionCounts) => void;
}) {
  const conversation = useContext(ConversationContext);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  // The reaction just added, whose count springs up.
  const [bumped, setBumped] = useBrief<Reaction | null>(null, 450);
  const popup = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Above the button like a tooltip, or below it without room, and inside the window.
  useLayoutEffect(() => {
    const node = popup.current;
    if (!choosing || !node || !opener.current) return;
    const anchor = opener.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = node;
    const left = anchor.left + anchor.width / 2 - width / 2;
    const above = anchor.top - height - 7;
    node.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    node.style.top = `${above >= 8 ? above : anchor.bottom + 7}px`;
    node.querySelector('button')?.focus({ preventScroll: true });
  }, [choosing]);
  useEffect(() => {
    if (!choosing) return;
    const close = () => setChoosing(false);
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!popup.current?.contains(target) && !opener.current?.contains(target)) close();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [choosing]);
  if (!conversation) return null;
  const { counts: shown, mine } = conversation.reactionsOf(subject, id, counts);

  async function toggle(content: Reaction) {
    if (busy) return;
    if (choosing) {
      setChoosing(false);
      opener.current?.focus();
    }
    setBusy(true);
    const next = await conversation!.toggle(subject, id, content, counts);
    setBusy(false);
    if (next && (next[content] ?? 0) > (shown[content] ?? 0)) setBumped(content);
    if (next) onCounts?.(next);
  }

  return (
    <div
      className="reactions"
      role="group"
      aria-label="Reactions"
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !choosing) return;
        event.preventDefault();
        event.stopPropagation();
        setChoosing(false);
        opener.current?.focus();
      }}
    >
      {reactions
        .filter(({ content }) => (shown[content] ?? 0) > 0)
        .map(({ content, emoji, label }) => (
          <button
            key={content}
            className={`reaction${bumped === content ? ' bumped' : ''}`}
            aria-pressed={mine.includes(content)}
            aria-label={`${label}: ${shown[content]}`}
            data-tooltip={mine.includes(content) ? `Take back ${label.toLowerCase()}` : label}
            onClick={() => void toggle(content)}
          >
            <span aria-hidden="true">{emoji}</span> {shown[content]}
          </button>
        ))}
      <button
        ref={opener}
        className="reaction reaction-add"
        aria-label="Add a reaction"
        aria-expanded={choosing}
        data-tooltip="Add a reaction"
        onClick={() => setChoosing(!choosing)}
      >
        <SmilePlus size={13} />
      </button>
      {choosing &&
        createPortal(
          <div
            ref={popup}
            className="reaction-choices"
            role="group"
            aria-label="Choose a reaction"
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (next && next !== opener.current && !event.currentTarget.contains(next))
                setChoosing(false);
            }}
          >
            {reactions.map(({ content, emoji, label }) => (
              <button
                key={content}
                aria-label={label}
                aria-pressed={mine.includes(content)}
                data-tooltip={label}
                onClick={() => void toggle(content)}
              >
                {emoji}
              </button>
            ))}
          </div>,
          opener.current?.closest('dialog') ?? document.body,
        )}
    </div>
  );
}
