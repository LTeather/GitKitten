import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { prepareClosing } from '../closingDialog';

export function Modal({
  title,
  className,
  initialFocus,
  children,
  onClose,
}: {
  title: string;
  className?: string;
  initialFocus?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    if (initialFocus) node?.querySelector<HTMLElement>(initialFocus)?.focus();
    return () => node?.close();
  }, [initialFocus]);
  // However it is closed, the dialog is removed right after this cleanup runs.
  useLayoutEffect(() => {
    const node = dialog.current;
    return () => {
      if (!node) return;
      const play = prepareClosing(node);
      queueMicrotask(() => {
        // Still there when React only re-runs effects, as in development.
        if (!node.isConnected) play();
      });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`modal${className ? ` ${className}` : ''}`}
      aria-label={title}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !document.querySelector('.context-menu') &&
          (event.target as Element).closest('dialog') === event.currentTarget
        ) {
          event.preventDefault();
          onClose();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close dialog" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
