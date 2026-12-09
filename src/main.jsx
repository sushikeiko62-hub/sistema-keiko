/**
 * ARRANQUE DE LA APLICACIÓN (main.jsx)
 * Carga React, activa las rutas, comparte el estado local e importa los estilos CSS.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './store';
import App from './App';
import './styles.css';
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode>
    <BrowserRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </BrowserRouter>
  </React.StrictMode>);

// QA builds only; never cache API or customer responses.
if(import.meta.env.PROD&&import.meta.env.VITE_KEIKO_OFFLINE_QA==='true'&&'serviceWorker' in navigator){
 window.addEventListener('load',()=>{navigator.serviceWorker.register('/keiko-offline-sw.js').catch(error=>console.warn('Offline shell not installed',error.message));});
}
