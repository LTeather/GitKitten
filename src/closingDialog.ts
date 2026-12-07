/**
 * Plays a dialog's opening animation in reverse after it has gone. The dialog itself
 * closes at once, so focus, shortcuts and the next action never wait: what fades is a
 * lifeless copy in the top layer.
 *
 * Call while the dialog is still in the page, then call the result once it is not.
 */
export function prepareClosing(dialog: HTMLDialogElement): () => void {
  if (
    !dialog.open ||
    !('showPopover' in dialog) ||
    document.documentElement.dataset.motion === 'reduced'
  )
    return () => {};
  const { width, height } = dialog.getBoundingClientRect();
  const ancestors: Element[] = [];
  for (let node = dialog.parentElement; node; node = node.parentElement) ancestors.push(node);
  const scrolled = [dialog, ...dialog.querySelectorAll<HTMLElement>('*')].map(
    (node) => [node.scrollLeft, node.scrollTop] as const,
  );
  return () => {
    const copy = dialog.cloneNode(true) as HTMLDialogElement;
    const nodes = [copy, ...copy.querySelectorAll<HTMLElement>('*')];
    nodes.forEach((node) => node.removeAttribute('id'));
    copy.removeAttribute('open');
    copy.classList.add('closing');
    copy.inert = true;
    copy.ariaHidden = 'true';
    copy.popover = 'manual';
    Object.assign(copy.style, { width: `${width}px`, height: `${height}px` });
    // In the same place, so it keeps the styles that come from the panel around it.
    (ancestors.find((node) => node.isConnected) ?? document.body).append(copy);
    copy.showPopover();
    nodes.forEach((node, index) => {
      const [left, top] = scrolled[index];
      if (left || top) node.scrollTo({ left, top, behavior: 'instant' });
    });
    copy.querySelectorAll('.choice-menu, .app-tooltip').forEach((node) => node.remove());
    const remove = () => copy.remove();
    copy.addEventListener('animationend', (event) => event.target === copy && remove());
    // In case the animation never runs, as in a hidden window.
    setTimeout(remove, 400);
  };
}
