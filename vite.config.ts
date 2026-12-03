import { defineConfig } from 'vite';

// GitHub Pages liefert ein Projekt-Repo unter https://<user>.github.io/<repo>/ aus.
// In CI steht GITHUB_REPOSITORY ("owner/repo") zur Verfügung; lokal greift der Fallback.
// Mit VITE_BASE lässt sich der Pfad überschreiben (z. B. "/" für eine eigene Domain).
const FALLBACK_REPO_NAME = 'Planet-runner';

export default defineConfig(({ command }) => {
  const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? FALLBACK_REPO_NAME;
  const base = process.env.VITE_BASE ?? (command === 'build' ? `/${repoName}/` : '/');

  return {
    base,
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          // three.js in einen eigenen, gut cachebaren Chunk auslagern
          manualChunks: { three: ['three'] },
        },
      },
    },
    server: { host: true, port: 5173 },
  };
});
