import { defineConfig } from 'vitest/config';

// P9 (plan §7): JS unit tests. Pure logic only — node environment, no DOM,
// no jsdom. Separate config file so the app's vite.config.js stays untouched
// and `vite build` is unaffected (test files are never in the app graph).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
});