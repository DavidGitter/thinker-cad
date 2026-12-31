import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // Manifold locates its .wasm file itself; pre-bundling would break that path.
  optimizeDeps: {
    exclude: ['manifold-3d'],
    // Scan the worker up front; finding its imports late makes the dev server reload the page.
    entries: ['index.html', 'src/geometry/worker.ts'],
  },
  test: { include: ['tests/**/*.test.ts'] },
});
