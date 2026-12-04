import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { PwaPrompts } from './components/PwaPrompts'
import { wakeBackend } from './lib/api'
import { listenForInstallPrompt, setThemeColor } from './lib/pwa'
import './index.css'

wakeBackend()
listenForInstallPrompt()

try {
  if (localStorage.getItem('cp_theme') === 'dark') {
    document.documentElement.classList.add('dark')
    setThemeColor(true)
  }
} catch {
  /* ignore */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
      <PwaPrompts />
      <Toaster richColors position="top-right" closeButton />
    </AuthProvider>
  </StrictMode>,
)
