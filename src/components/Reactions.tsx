import { useContext, useEffect, useRef, useState } from 'react';
import { SmilePlus } from 'lucide-react';
import { reactions, type Reaction, type ReactionCounts, type Subject } from '../comments';
import { ConversationContext } from '../hooks/useTalk';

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
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!choosing) return;
    root.current?.querySelector<HTMLElement>('.reaction-choices button')?.focus();
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setChoosing(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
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
    if (next) onCounts?.(next);
  }

  return (
    <div
      className="reactions"
      role="group"
      aria-label="Reactions"
      aria-busy={busy}
      ref={root}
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
            className="reaction"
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
      {choosing && (
        <div className="reaction-choices" role="group" aria-label="Choose a reaction">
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
        </div>
      )}
    </div>
  );
}
