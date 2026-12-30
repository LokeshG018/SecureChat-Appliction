import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from './utils/AuthContext';
import { ToastProvider } from './components/common/Toast';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </AuthProvider>
  </React.StrictMode>
);
