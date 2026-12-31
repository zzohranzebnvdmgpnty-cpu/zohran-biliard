import { defineConfig } from 'vite';

export default defineConfig({
  // Relative URLs: the build runs from any folder or static host.
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks: (id: string) =>
          id.includes('rapier3d') ? 'physics' : id.includes('node_modules/three') ? 'three' : undefined,
      },
    },
  },
});
