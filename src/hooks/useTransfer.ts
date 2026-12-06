import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api } from '../api';
import { useToast } from '../components/Toasts';
import { errorMessage, type TransferProgress } from '../types';

/**
 * Progress of the clone, fetch, pull or push running in a folder, and a way to
 * stop it. Cancelling ends the request itself with a `cancelled` error.
 */
export function useTransfer(path: string, running: boolean) {
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!running) return;
    let live = true;
    const unlisten = listen<{ path: string; progress: TransferProgress }>(
      'transfer-progress',
      ({ payload }) => {
        if (live && payload.path === path) setProgress(payload.progress);
      },
    );
    return () => {
      live = false;
      setProgress(null);
      setCancelling(false);
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, [path, running]);

  async function cancel() {
    setCancelling(true);
    try {
      if (await api.cancelTransfer(path)) return;
      toast.info('Too late to cancel: it is almost done.');
    } catch (error) {
      toast.error(errorMessage(error));
    }
    setCancelling(false);
  }
  return { progress, cancelling, cancel };
}
