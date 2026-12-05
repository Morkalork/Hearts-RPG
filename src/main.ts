/// <reference types="vite/client" />
import './ui/style.css';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root === null) {
  throw new Error('Missing #app element');
}
const app = new App(root);
app.render();

// Offline play and installation. Skipped in development so the dev server is never cached.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
      console.warn('Service worker registration failed', error);
    });
  });
}
