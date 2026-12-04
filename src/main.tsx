import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { UpdateProvider } from './components/AppUpdates';
import { ToastProvider } from './components/Toasts';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <UpdateProvider>
        <App />
      </UpdateProvider>
    </ToastProvider>
  </React.StrictMode>,
);
