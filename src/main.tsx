import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function syncShareUrlMeta(): void {
  const currentUrl = `${window.location.origin}${window.location.pathname}`;

  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = currentUrl;

  let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (!ogUrl) {
    ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    document.head.appendChild(ogUrl);
  }
  ogUrl.setAttribute('content', currentUrl);
}

syncShareUrlMeta();

createRoot(document.getElementById('root')!).render(<App />);
