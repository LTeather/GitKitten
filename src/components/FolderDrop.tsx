import { useEffect, useRef, useState } from 'react';
import { listen, TauriEvent } from '@tauri-apps/api/event';
import { FolderOpen } from 'lucide-react';
import { desktop } from '../api';
import { shortcutsBlocked } from '../shortcuts';

interface Props {
  onFolder: (path: string) => void;
  onError: (message: string) => void;
}

/** Opens a folder dropped onto the window from the file manager. */
export function FolderDrop(props: Props) {
  const [over, setOver] = useState(false);
  const current = useRef(props);
  current.current = props;
  useEffect(() => {
    if (!desktop) return;
    // An open dialog has its own business; dropping waits until it is closed.
    const listeners = [
      listen<{ paths: string[] }>(TauriEvent.DRAG_ENTER, ({ payload }) =>
        setOver(payload.paths.length > 0 && !shortcutsBlocked()),
      ),
      listen(TauriEvent.DRAG_LEAVE, () => setOver(false)),
      listen<{ paths: string[] }>(TauriEvent.DRAG_DROP, ({ payload }) => {
        setOver(false);
        if (!payload.paths.length || shortcutsBlocked()) return;
        if (payload.paths.length > 1) current.current.onError('Drop one folder at a time.');
        else current.current.onFolder(payload.paths[0]);
      }),
    ];
    return () => listeners.forEach((listener) => void listener.then((stop) => stop()));
  }, []);
  return over ? (
    <div className="folder-drop" role="status">
      <FolderOpen size={30} aria-hidden="true" />
      <strong>Drop a folder to open it</strong>
    </div>
  ) : null;
}
