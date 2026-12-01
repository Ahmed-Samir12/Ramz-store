import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Where the Express API runs during development (see server/.env: PORT). */
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // The browser only ever talks to this origin, so cookies and CSRF behave exactly as in
    // production (same origin, no CORS). Vite forwards API calls to Express.
    proxy: { '/api': API_ORIGIN, '/livez': API_ORIGIN, '/healthz': API_ORIGIN },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false, // do not publish readable source maps
    // Never inline assets as data: URIs: the server's CSP only allows data: for images.
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
    testTimeout: 15000,
  },
});
