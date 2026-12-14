import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: './',
  clearScreen: false,
  // P1: keep debug logs out of production bundles. `pure` removes
  // console.log/info/debug call statements (their return values are never
  // used) while leaving console.warn/console.error intact for real error
  // reporting. Dev builds are unaffected.
  esbuild:
    mode === 'production'
      ? { pure: ['console.log', 'console.info', 'console.debug'] }
      : {},
  build: {
    outDir: 'build',
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // Without this Vite watches the whole project root, including
      // `src-tauri/target`. When `tauri dev` rebuilds after a Rust edit it
      // overwrites `flexclaude_terminal.exe` while the old one is still
      // running, and chokidar dies on the locked file with EBUSY — which
      // takes the dev server (and therefore the app) down with it.
      ignored: ['**/src-tauri/**', '**/node_modules/**', '**/build/**'],
    },
  },
}));
