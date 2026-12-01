import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import 'virtual:tokens.css';
import './styles/fonts.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/mobile.css';
import './styles/motion.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
