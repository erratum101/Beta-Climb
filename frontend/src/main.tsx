import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { captureInstallPrompt } from './shared/installPrompt'
import './shared/styles.css'
import '@fontsource/manrope/500.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/manrope/700.css'
import '@fontsource/manrope/800.css'
import './shared/redesign.css'
import './features/community/community.css'
import '@fontsource/montserrat-alternates/400.css'
import '@fontsource/montserrat-alternates/500.css'
import '@fontsource/montserrat-alternates/600.css'
import '@fontsource/montserrat-alternates/700.css'
import '@fontsource/montserrat-alternates/800.css'
import './shared/landing.css'

captureInstallPrompt()

document.addEventListener('gesturestart', (event) => {
  if (!document.querySelector('.screen.landing')) event.preventDefault()
}, { passive: false })

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
