import React from 'react';
import ReactDOM from 'react-dom/client';
import { isTauri } from '@tauri-apps/api/core';
import { installProductionWebviewGuards } from './productionWebview';
import './styles/main.scss';

// Outside the desktop app, run against the in-memory sandbox. It must be in
// place before the app's modules load, because they read the bridge once.
async function start() {
  if (import.meta.env.PROD && isTauri()) installProductionWebviewGuards(window);
  if (!isTauri()) (await import('./sandbox/install')).installSandbox();
  const [{ default: App }, { UpdateProvider }, { ToastProvider }] = await Promise.all([
    import('./App'),
    import('./components/AppUpdates'),
    import('./components/Toasts'),
  ]);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ToastProvider>
        <UpdateProvider>
          <App />
        </UpdateProvider>
      </ToastProvider>
    </React.StrictMode>,
  );
}

void start();
