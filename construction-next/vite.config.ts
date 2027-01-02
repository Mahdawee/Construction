import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const port = process.env.PORT ?? loadEnv(mode, process.cwd(), '').PORT ?? '4173';
  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      allowedHosts: ['.e2b.app'],
      proxy: { '/api': `http://127.0.0.1:${port}` },
    },
  };
});
