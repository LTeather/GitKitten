import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// @ts-expect-error Build helper is plain JavaScript.
import { fileIconsPlugin } from './scripts/file-icons.mjs';
import packageJson from './package.json' with { type: 'json' };
export default defineConfig({
  plugins: [react(), fileIconsPlugin()],
  // The release workflow keeps package.json's version in step with the app's.
  define: { __APP_VERSION__: JSON.stringify(packageJson.version) },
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
