import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { marked, type Token, type Tokens } from 'marked';
import { api } from '../api';
import type { GitHubRemote } from '../github';
import {
  decodeEntities,
  htmlImage,
  htmlText,
  linkReferences,
  repositoryUrl,
  resolveLink,
  stripComments,
} from '../markdown';
import { highlightCode } from '../syntax';
import { errorMessage } from '../types';
import { Modal } from './Modal';
import { SyntaxTokens } from './SyntaxTokens';
import { Spinner } from './Spinner';

/** The line a review comment is on, for showing and applying its suggested changes. */
export interface SuggestionTarget {
  /** The line as the pull request has it. */
  original?: string;
  /** Put the suggested lines in place of it in the working file. */
  apply?: (lines: string[]) => Promise<void>;
}
export const SuggestionContext = createContext<SuggestionTarget | null>(null);

/**
 * Text from GitHub with its Markdown formatting. Parsed tokens become elements
 * here, so HTML in the text is only ever shown as text. Images are links: loading
 * them would tell whoever hosts them that the text was read.
 */
export function Markdown({
  text,
  remote,
  onError,
}: {
  text: string;
  remote: GitHubRemote;
  onError: (message: string) => void;
}) {
  const base = repositoryUrl(remote);
  const tokens = useMemo(
    () => marked.lexer(stripComments(text), { gfm: true, breaks: true }),
    [text],
  );
  const [leaving, setLeaving] = useState<string | null>(null);
  const report = (error: unknown) => onError(errorMessage(error));

  const follow = (url: string) => {
    const { origin } = new URL(url);
    if (origin === new URL(base).origin || origin === 'https://github.com')
      void api.openUrl(url).catch(report);
    else setLeaving(url);
  };
  const link = (url: string | null, children: ReactNode, key: number) =>
    url ? (
      <button
        type="button"
        role="link"
        className="markdown-link"
        data-tooltip={url}
        key={key}
        onClick={() => follow(url)}
      >
        {children}
      </button>
    ) : (
      <span key={key}>{children}</span>
    );
  const image = (href: string, alt: string, key: number) =>
    link(
      resolveLink(href, base),
      <>
        <ImageIcon size={12} aria-hidden="true" /> {alt || 'Image'}
      </>,
      key,
    );
  const plain = (value: string, linked: boolean) =>
    linked
      ? value
      : linkReferences(value, base).map((part, index) =>
          typeof part === 'string' ? part : link(part.url, part.text, index),
        );

  /** `linked` is set inside a link, where `#12` must not become another one. */
  const render = (list: Token[] | undefined, linked = false): ReactNode[] =>
    (list ?? []).map((token, key) => {
      switch (token.type) {
        case 'space':
        case 'def':
          return null;
        case 'heading':
          return (
            <p className="markdown-heading" role="heading" aria-level={4} key={key}>
              {render(token.tokens, linked)}
            </p>
          );
        case 'paragraph':
          return <p key={key}>{render(token.tokens, linked)}</p>;
        case 'blockquote':
          return <blockquote key={key}>{render(token.tokens, linked)}</blockquote>;
        case 'hr':
          return <hr key={key} />;
        case 'br':
          return <br key={key} />;
        case 'code':
          if (token.lang === 'suggestion') return <SuggestedChange key={key} text={token.text} />;
          return (
            <pre key={key}>
              <code className="syntax-code">
                <SyntaxTokens tokens={highlightCode(token.text, token.lang ?? '')} />
              </code>
            </pre>
          );
        case 'codespan':
          return <code key={key}>{token.text}</code>;
        case 'strong':
          return <strong key={key}>{render(token.tokens, linked)}</strong>;
        case 'em':
          return <em key={key}>{render(token.tokens, linked)}</em>;
        case 'del':
          return <del key={key}>{render(token.tokens, linked)}</del>;
        case 'link':
          return link(resolveLink(token.href, base), render(token.tokens, true), key);
        case 'image':
          return image(token.href, decodeEntities(token.text), key);
        case 'list': {
          const items = (token as Tokens.List).items.map((item, index) => (
            <li key={index} className={item.task ? 'task' : undefined}>
              {item.task && (
                <input
                  type="checkbox"
                  checked={!!item.checked}
                  disabled
                  readOnly
                  aria-label={item.checked ? 'Done' : 'Not done'}
                />
              )}
              <div>{render(item.tokens, linked)}</div>
            </li>
          ));
          return token.ordered ? (
            <ol start={Number(token.start) || 1} key={key}>
              {items}
            </ol>
          ) : (
            <ul key={key}>{items}</ul>
          );
        }
        // The list item above already shows its checkbox.
        case 'checkbox':
          return null;
        case 'table': {
          const table = token as Tokens.Table;
          return (
            <div className="markdown-table" key={key}>
              <table>
                <thead>
                  <tr>
                    {table.header.map((cell, index) => (
                      <th key={index}>{render(cell.tokens, linked)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, column) => (
                        <td key={column}>{render(cell.tokens, linked)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        case 'html': {
          const picture = htmlImage(token.raw);
          if (picture) return image(picture.href, picture.alt, key);
          const value = htmlText(token.raw);
          if (!token.block) return <span key={key}>{value}</span>;
          return value.trim() ? (
            <p className="markdown-html" key={key}>
              {plain(value.trim(), linked)}
            </p>
          ) : null;
        }
        case 'text':
          return (
            <span key={key}>
              {token.tokens
                ? render(token.tokens, linked)
                : plain(decodeEntities(token.text), linked)}
            </span>
          );
        case 'escape':
          return <span key={key}>{token.text}</span>;
        default:
          return <span key={key}>{token.raw}</span>;
      }
    });

  return (
    <div className="markdown">
      {render(tokens)}
      {leaving && (
        <Modal title="Open this link?" onClose={() => setLeaving(null)}>
          <p className="dialog-description">This link leaves GitHub and opens in your browser:</p>
          <p className="dialog-description markdown-address">{leaving}</p>
          <div className="modal-actions">
            <button onClick={() => setLeaving(null)}>Cancel</button>
            <button
              className="primary"
              onClick={() => {
                setLeaving(null);
                void api.openExternal(leaving).catch(report);
              }}
            >
              Open link
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** A ```suggestion block: the line it replaces and what it becomes. */
function SuggestedChange({ text }: { text: string }) {
  const target = useContext(SuggestionContext);
  const [busy, setBusy] = useState(false);
  // An empty suggestion removes the line.
  const lines = text === '' ? [] : text.split('\n');
  return (
    <div className="suggested-change" role="group" aria-label="Suggested change">
      <div className="suggested-head">
        <span>Suggested change</span>
        {target?.apply && (
          <button
            disabled={busy}
            data-tooltip="Make this change in your working file, to commit with your next commit"
            onClick={() => {
              setBusy(true);
              void target.apply!(lines).finally(() => setBusy(false));
            }}
          >
            {busy && <Spinner size={11} />}
            Apply to working file
          </button>
        )}
      </div>
      <div className="suggested-lines">
        {target?.original !== undefined && (
          <div className="diff-line remove">
            <code>-{target.original}</code>
          </div>
        )}
        {lines.map((line, index) => (
          <div key={index} className="diff-line add">
            <code>+{line}</code>
          </div>
        ))}
      </div>
    </div>
  );
}
