import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    plugins: [
      {
        // fflate (bundled via youtubei.js) declares `var require`; make electron-vite's CJS shim a `var` too so they coexist.
        name: 'cjs-shim-var',
        generateBundle(_opts: unknown, bundle: Record<string, { type: string; code?: string }>) {
          for (const c of Object.values(bundle))
            if (c.type === 'chunk' && c.code) c.code = c.code.replace('const require = __shims_module__', 'var require = __shims_module__');
        }
      }
    ],
    build: {
      // youtubei.js / electron-store are ESM-only; bundle them so the packaged app has no resolution surprises.
      externalizeDeps: { exclude: ['youtubei.js', 'electron-store', 'conf'] },
      rollupOptions: { input: { index: resolve('src/main/index.ts') } }
    }
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          botguard: resolve('src/preload/botguard.ts')
        },
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
    plugins: [
      react(),
      {
        // Dev server only: React Refresh injects an inline preamble and HMR uses a websocket.
        name: 'dev-csp',
        apply: 'serve',
        transformIndexHtml: (html: string) =>
          html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://localhost:*")
      }
    ],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          mini: resolve('src/renderer/mini.html'),
          botguard: resolve('src/renderer/botguard.html')
        }
      }
    }
  }
});
