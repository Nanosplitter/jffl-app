import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';

// Paths an older version of the site may have registered a service worker at.
const RETIRED_SERVICE_WORKERS = ['sw.js', 'service-worker.js', 'serviceworker.js', 'firebase-messaging-sw.js', 'flutter_service_worker.js', 'ngsw-worker.js'];

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0') },
  plugins: [react(), {
  name: 'retired-service-workers',
  apply: 'build',
  async generateBundle() {
    const source = await readFile('scripts/retired-service-worker.js', 'utf8');
    for (const fileName of RETIRED_SERVICE_WORKERS) this.emitFile({ type: 'asset', fileName, source });
  },
}, {
  name: 'live-local-snapshot',
  configureServer(server) {
    server.middlewares.use('/__local-data', async (_req, res) => {
      try {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(await readFile('functions/local-data.json', 'utf8'));
      } catch { res.statusCode = 503; res.end('{}'); }
    });
  },
}] });
