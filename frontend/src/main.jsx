import './requests';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import 'bootstrap/dist/css/bootstrap.min.css';
import './styles/suite.css';
import './styles/system.css';
import './styles/atlas.css';
import './styles/app-shell.css';
import './styles/workflows.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
