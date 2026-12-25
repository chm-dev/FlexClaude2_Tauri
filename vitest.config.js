import { defineConfig } from 'vitest/config';

// P9 (plan §7): JS unit tests. Pure logic only — node environment, no DOM,
// no jsdom. Separate config file so the app's vite.config.js stays untouched
// and `vite build` is unaffected (test files are never in the app graph).
export default defineConfig({
  // Mirror vite.config.js so `currentPlatform()` sees the real test host
  // (platform/explorerPath.js). Tests that exercise Windows vs POSIX gating
  // pass the platform explicitly so they do not depend on the CI OS.
  define: {
    __APP_PLATFORM__: JSON.stringify(process.platform),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
});
