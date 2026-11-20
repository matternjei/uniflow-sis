import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installSkipLinkFocus } from './utils/skipLink';

installSkipLinkFocus();

const recoverFromStaleAssets = async () => {
  const recoveryKey = 'stale-asset-recovery-attempted';
  if (sessionStorage.getItem(recoveryKey) === window.location.pathname) return;
  sessionStorage.setItem(recoveryKey, window.location.pathname);

  await Promise.all([
    'caches' in window
      ? caches.keys().then(keys => Promise.all(keys
          .filter(key => key.includes('static-assets') || key.includes('workbox-precache'))
          .map(key => caches.delete(key))))
      : Promise.resolve(),
    'serviceWorker' in navigator
      ? navigator.serviceWorker.getRegistrations().then(registrations => Promise.all(registrations.map(registration => registration.update())))
      : Promise.resolve(),
  ]);

  window.location.reload();
};

window.addEventListener('vite:preloadError', event => {
  event.preventDefault();
  void recoverFromStaleAssets();
});

window.addEventListener('unhandledrejection', event => {
  if (String(event.reason?.message || event.reason).includes('Failed to fetch dynamically imported module')) {
    event.preventDefault();
    void recoverFromStaleAssets();
  }
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
