import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/openapi-kids/',
  plugins: [react()],
  server: {
    port: 5173,
  },
})
