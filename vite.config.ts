import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ['react-dom'] },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/test-results/**', '**/output/**'] },
  },
  clearScreen: false,
  test: { include: ['src/**/*.test.ts'] },
});
