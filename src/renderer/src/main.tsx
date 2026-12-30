import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { tauriApi } from './tauriApi'
import './styles.css'

if (!window.langliveApi) {
  window.langliveApi = tauriApi
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
