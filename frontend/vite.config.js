import process from 'node:process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('../backend/', import.meta.url));
export default defineConfig(({ mode }) => {
  const local = loadEnv(mode, process.cwd(), 'VITE_');
  const port = loadEnv(mode, backend, 'PORT').PORT || process.env.PORT || 5000;
  const proxy = { '/api': local.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:' + port };
  return {
    plugins: [react()],
    server: { proxy, strictPort:true, fs: { allow: [fileURLToPath(new URL('./', import.meta.url))] } },
    preview: { proxy },
    esbuild: { logOverride: { 'react-19-ref-warning': 'silent' }, drop: mode === 'production' ? ['console', 'debugger'] : [] },
    build: { sourcemap: false },
  };
});
