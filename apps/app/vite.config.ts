import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The client: `npm run dev:client` serves it with the server of `npm run dev:server` behind /api.
export default defineConfig({
  root: 'src/client',
  plugins: [react()],
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
})
