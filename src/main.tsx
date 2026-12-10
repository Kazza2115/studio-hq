import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { StudioProvider } from './lib/studio'
import { ToastProvider } from './components/ui'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <StudioProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </StudioProvider>
    </BrowserRouter>
  </StrictMode>,
)
