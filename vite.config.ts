import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// @ts-expect-error Build helper is plain JavaScript.
import { fileIconsPlugin } from './scripts/file-icons.mjs';
// @ts-expect-error Build helper is plain JavaScript.
import { appVersion } from './scripts/app-version.mjs';
export default defineConfig({
  plugins: [react(), fileIconsPlugin()],
  // The latest release tag, like the native app (see scripts/tauri.mjs).
  define: { __APP_VERSION__: JSON.stringify(appVersion(import.meta.dirname)) },
  build: { cssMinify: 'lightningcss' },
  optimizeDeps: { include: ['react-dom'] },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/test-results/**', '**/output/**'] },
  },
  clearScreen: false,
  test: { include: ['src/**/*.test.ts'] },
});
