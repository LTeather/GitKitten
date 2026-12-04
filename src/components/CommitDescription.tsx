import { useId, useLayoutEffect, useRef, useState } from 'react';

const LIST_ITEM = /^\s*([-*+•]|\d+[.)])\s/;

/**
 * Join hard-wrapped lines (Git's 72-column habit) into flowing paragraphs, so
 * the text wraps to the panel instead of leaving short orphan lines. Blank
 * lines, list items and indented lines keep their own line.
 */
export function reflow(text: string) {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph.split('\n').reduce((out, line) => {
        if (!out) return line;
        if (LIST_ITEM.test(line) || /^\s{2,}\S/.test(line)) return `${out}\n${line}`;
        return `${out} ${line.trim()}`;
      }, ''),
    )
    .join('\n\n');
}

/** A commit body, limited to a few lines until expanded. */
export function CommitDescription({ text }: { text: string }) {
  const body = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // Offer the toggle only when the clamped text is actually cut off; the panel
  // can be resized, so measure again whenever it changes width.
  useLayoutEffect(() => {
    const element = body.current;
    if (!element || expanded) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <section className="commit-description" aria-label="Commit description">
      <h3>Description</h3>
      <p ref={body} id={id} className={`commit-body ${expanded ? '' : 'collapsed'}`}>
        {reflow(text)}
      </p>
      {(overflows || expanded) && (
        <button
          className="description-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </section>
  );
}
