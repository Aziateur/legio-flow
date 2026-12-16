import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Auto-recover once if a fresh Cloudflare Pages deploy invalidates a preloaded Vite asset chunk
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'legio_preload_reload_at';
    const last = Number(sessionStorage.getItem(key) || '0');
    if (!last || Date.now() - last > 15_000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
