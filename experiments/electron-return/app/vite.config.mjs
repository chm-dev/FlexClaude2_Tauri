// Research-only Vite config: builds the CURRENT FlexTerm frontend
// (repo root src/, unmodified) against Electron shims for the Tauri modules.
// Output: experiments/electron-return/build (loaded by app/main.js).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const shims = path.join(here, 'shims');
const repoRoot = path.resolve(here, '..', '..', '..');

export default defineConfig(({ mode }) => ({
  root: repoRoot,
  define: {
    __APP_PLATFORM__: JSON.stringify(process.platform),
    // Electron spike is a production build (WebGL terminal renderer on,
    // matching the Tauri release build's default).
    'import.meta.env.DEV': 'false',
  },
  resolve: {
    alias: {
      '@tauri-apps/api/core': path.join(shims, 'core.js'),
      '@tauri-apps/api/event': path.join(shims, 'event.js'),
      '@tauri-apps/plugin-dialog': path.join(shims, 'dialog.js'),
      '@tauri-apps/plugin-opener': path.join(shims, 'opener.js'),
    },
  },
  plugins: [react()],
  base: './',
  clearScreen: false,
  esbuild:
    mode === 'production'
      ? { pure: ['console.log', 'console.info', 'console.debug'] }
      : {},
  build: {
    outDir: path.join(here, '..', 'build'),
    emptyOutDir: true,
    target: 'chrome130',
  },
  css: {
    preprocessorOptions: {
      scss: {
        api: 'modern',
        silenceDeprecations: ['import'],
      },
    },
  },
  logLevel: 'info',
}));
