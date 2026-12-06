import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The browser talks to a single origin; /api is proxied to the backend.
// Hosts for the Base44 preview proxy are appended by Vite from __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    watch: process.env.BASE44_PREVIEW_MODE === '1' ? { usePolling: true, interval: 300 } : undefined,
    proxy: { '/api': { target: process.env.API_TARGET || 'http://localhost:4000', changeOrigin: true } },
  },
});
