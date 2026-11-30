import { BrowserRouter } from 'react-router-dom';
import { createRoot } from 'react-dom/client';
import './index.css';
import './style/icons.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { reloadAfterUpload } from './utils/chunkReload.js';

// a page file that disappeared after an upload: reload (once) to get the new ones
window.addEventListener('vite:preloadError', (event) => {
  if (reloadAfterUpload()) event.preventDefault();
});

createRoot(document.getElementById('root')).render(
  <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </BrowserRouter>
);