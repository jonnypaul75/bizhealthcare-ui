import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/master.css'

const restoredPath = sessionStorage.getItem('bizsuite_spa_path')
if (restoredPath) {
  sessionStorage.removeItem('bizsuite_spa_path')
  const base = import.meta.env.BASE_URL
  const baseUrl = base === '/' ? '' : base.replace(/\/$/, '')
  window.history.replaceState(null, '', `${baseUrl}${restoredPath}`)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    }).catch(() => {})
  })
}
