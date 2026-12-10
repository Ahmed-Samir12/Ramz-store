// loader.css first: the boot loader in index.html must be styled before the rest (ADR-047).
import './styles/loader.css';
import '@fontsource/tajawal/arabic-400.css';
import '@fontsource/tajawal/arabic-500.css';
import '@fontsource/tajawal/arabic-700.css';
import '@fontsource/tajawal/latin-400.css';
import '@fontsource/tajawal/latin-700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/site.css';
import './styles/home.css';
import './styles/catalog.css';
import './styles/availability.css';
import './styles/staff.css';
import './styles/chat.css';
import './styles/dashboard.css';
import './styles/account.css';
import './styles/print.css'; // last: print rules win over screen styles

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.jsx';
import { watchStaleChunks } from './lib/staleChunks.js';

watchStaleChunks(); // F6: an old tab after a deploy reloads once instead of breaking

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element in index.html');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
