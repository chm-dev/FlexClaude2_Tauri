import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  // Platform the bundle is built for, baked in as a string literal:
  // `platform/explorerPath.js` uses it to gate Windows- vs POSIX-shaped
  // paths without sniffing the webview user agent (WebKitGTK's UA is not a
  // contract). The Vite config runs on the target machine, so
  // `process.platform` is the app's OS. Vitest config mirrors this.
  define: {
    __APP_PLATFORM__: JSON.stringify(process.platform),
  },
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
  css: {
    preprocessorOptions: {
      scss: {
        // P10: Dart Sass modern API (kills the legacy-js-api warnings; Vite 5
        // still defaults to the legacy API).
        api: 'modern',
        // The only remaining @import is flexlayout-react/style/_base in
        // flex_theme.scss — required by flexlayout 0.7's mixin-injection
        // contract (@use compiles it in an isolated scope and breaks theming;
        // see the comment there). Our own stylesheets are all @use now.
        silenceDeprecations: ['import'],
      },
    },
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
