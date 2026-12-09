import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useSlide } from '../hooks/useSlide';
import { describeError } from '../gitErrors';
import { capitalize } from '../types';
import { Spinner } from './Spinner';

export type ToastKind = 'error' | 'success' | 'info';

interface Toast {
  id: number;
  kind: ToastKind;
  /** Replaces the kind's label, as for errors Git explains badly. */
  title?: string;
  message: string;
  /** Bumped when the same message is raised again, restarting the timer. */
  version: number;
  count: number;
}

type Notify = (message: string) => void;
interface ToastApi {
  error: Notify;
  success: Notify;
  info: Notify;
  dismiss: (id: number) => void;
  /** Show what is running, until it is null and a result takes its place. */
  working: (message: string | null) => void;
}

const DURATION: Record<ToastKind, number> = { error: 8000, success: 4000, info: 5000 };
const MAX_VISIBLE = 4;
const ToastContext = createContext<ToastApi | null>(null);

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error('useToast must be used inside ToastProvider');
  return toast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [working, setWorking] = useState<string | null>(null);
  const nextId = useRef(0);
  // The others close the gap when one leaves.
  const list = useSlide<HTMLElement>(`${toasts.map((toast) => toast.id)} ${!!working}`);

  const dismiss = useCallback(
    (id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)),
    [],
  );

  const push = useCallback((kind: ToastKind, message: string, title?: string) => {
    // Git's own messages often start in lower case.
    const text = capitalize(message.trim());
    if (!text) return;
    setToasts((current) => {
      const existing = current.find((toast) => toast.kind === kind && toast.message === text);
      if (existing)
        return current.map((toast) =>
          toast === existing
            ? { ...toast, version: toast.version + 1, count: toast.count + 1 }
            : toast,
        );
      const toast = { id: ++nextId.current, kind, title, message: text, version: 0, count: 1 };
      return [...current, toast].slice(-MAX_VISIBLE);
    });
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      error: (message) => {
        const friendly = describeError(message);
        push('error', friendly.message, friendly.title);
      },
      success: (message) => push('success', message),
      info: (message) => push('info', message),
      dismiss,
      working: setWorking,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section ref={list} className="toast-region" aria-label="Notifications">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
        ))}
        {working && (
          <div className="toast working" data-slide="working" role="status">
            <span className="toast-icon">
              <Spinner size={16} />
            </span>
            <div className="toast-body">
              <strong>{working}</strong>
            </div>
            {/* Git does not say how far a rebase or merge has got, only that it is busy. */}
            <span className="transfer-bar waiting working-bar" aria-hidden="true">
              <span />
            </span>
          </div>
        )}
      </section>
    </ToastContext.Provider>
  );
}

const ICONS = { error: CircleAlert, success: CircleCheck, info: Info };
const LABELS = { error: 'Error', success: 'Done', info: 'Note' };

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const remaining = useRef(DURATION[toast.kind]);
  const paused = hovered || focused;
  const Icon = ICONS[toast.kind];

  useEffect(() => {
    // Switching apps with the pointer over a toast must not leave it paused.
    const blur = () => setHovered(false);
    window.addEventListener('blur', blur);
    return () => window.removeEventListener('blur', blur);
  }, []);

  // A repeated message restarts the countdown (and, via its key, the progress bar).
  useEffect(() => {
    remaining.current = DURATION[toast.kind];
  }, [toast.version, toast.kind]);

  useEffect(() => {
    if (paused || leaving) return;
    const started = performance.now();
    const timer = window.setTimeout(() => setLeaving(true), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [paused, leaving, toast.version]);

  return (
    <div
      data-slide={toast.id}
      className={`toast ${toast.kind}${leaving ? ' leaving' : ''}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onClick={(event) => {
        // Dragging over the message selects it, to copy an error for example.
        const selection = window.getSelection();
        if (selection?.isCollapsed === false && selection.containsNode(event.currentTarget, true))
          return;
        setLeaving(true);
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onDismiss();
      }}
    >
      <Icon className="toast-icon" size={16} aria-hidden />
      <div className="toast-body">
        <strong>
          {toast.title ?? LABELS[toast.kind]}
          {toast.count > 1 && <span className="toast-count">×{toast.count}</span>}
        </strong>
        <p>{toast.message}</p>
      </div>
      <button
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={() => setLeaving(true)}
      >
        <X size={14} />
      </button>
      <div
        key={toast.version}
        className="toast-progress"
        aria-hidden
        style={{
          animationDuration: `${DURATION[toast.kind]}ms`,
          animationPlayState: paused || leaving ? 'paused' : 'running',
        }}
      />
    </div>
  );
}
