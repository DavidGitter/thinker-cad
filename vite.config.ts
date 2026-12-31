import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Manifold locates its .wasm file itself; pre-bundling would break that path.
  optimizeDeps: { exclude: ['manifold-3d'] },
  test: { include: ['tests/**/*.test.ts'] },
});
