import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
// @ts-expect-error Build helper is plain JavaScript.
import { fileIconsPlugin } from './scripts/file-icons.mjs';
export default defineConfig({
  plugins: [react(), fileIconsPlugin()],
  optimizeDeps: { include: ['react-dom'] },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/test-results/**', '**/output/**'] },
  },
  clearScreen: false,
  test: { include: ['src/**/*.test.ts'] },
});
