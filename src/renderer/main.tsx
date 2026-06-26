import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { Toaster } from 'sonner';

window.addEventListener('unhandledrejection', (e) => {
  console.error('Unhandled promise rejection:', e.reason);
  // Prevent default to prevent white-screen crashes in some Electron conditions
  e.preventDefault();
});

window.addEventListener('error', (e) => {
  console.error('Global JS error:', e.error);
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <Toaster theme="dark" position="bottom-right" />
  </React.StrictMode>,
);
