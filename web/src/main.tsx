import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import 'virtual:tokens.css';
import './styles/fonts.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/mobile.css';
import './styles/demo.css';
import './styles/motion.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

//регистрируем Service Worker только в собранном приложении, чтобы не мешать горячей перезагрузке Vite
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
