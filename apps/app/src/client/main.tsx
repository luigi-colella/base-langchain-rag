import '@cloudscape-design/global-styles/index.css'
import { QueryClient } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'

const root = document.getElementById('root')
if (root === null) {
  throw new Error('The page has no #root element')
}
createRoot(root).render(
  <StrictMode>
    <App queryClient={new QueryClient()} />
  </StrictMode>,
)
