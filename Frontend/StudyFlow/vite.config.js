import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/features/graph/**/*.test.jsx', 'src/features/notes/**/*.test.js', 'src/features/theme/**/*.test.js', 'src/pages/NotesPage.test.jsx'],
    restoreMocks: true,
  },
})
