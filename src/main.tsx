import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { translationsReady } from './i18n'
import './styles.css'
import './components/ProWorkspace.css'
import './components/SessionAgenda.css'
import './components/BookingFlows.css'

void translationsReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
