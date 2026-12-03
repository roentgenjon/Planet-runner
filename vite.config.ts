import { defineConfig, type Plugin } from 'vite';

// GitHub Pages liefert ein Projekt-Repo unter https://<user>.github.io/<repo>/ aus.
// In CI steht GITHUB_REPOSITORY ("owner/repo") zur Verfügung; lokal greift der Fallback.
// Mit VITE_BASE lässt sich der Pfad überschreiben (z. B. "/" für eine eigene Domain).
const FALLBACK_REPO_NAME = 'Planet-runner';

/** Schreibt die Versionsnummer des Builds nach dist/version.json: Offene Tabs erkennen damit, dass es eine neuere Version gibt. */
function versionFile(version: string): Plugin {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
    },
  };
}

export default defineConfig(({ command }) => {
  const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? FALLBACK_REPO_NAME;
  const base = process.env.VITE_BASE ?? (command === 'build' ? `/${repoName}/` : '/');

  // Kurzer Commit-Hash (in CI) plus Bauzeit; lokal "dev"
  const sha = process.env.GITHUB_SHA?.slice(0, 7);
  const version = command === 'build' ? `${sha ?? 'lokal'}.${Date.now().toString(36)}` : 'dev';

  return {
    base,
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: command === 'build' ? [versionFile(version)] : [],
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
