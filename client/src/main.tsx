// Old share links looked like /?join=123456. Send them to the join page.
try{const q=new URLSearchParams(location.search),c=(q.get('join')||'').replace(/\D/g,'').slice(0,6);if(location.pathname==='/'&&c)history.replaceState(null,'',`/join?id=${c}`)}catch{}
import React from 'react';import{createRoot}from'react-dom/client';import App from './App';import './styles.css';import './games/games.css';import './learn.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('Quizme offline support could not be enabled.', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
