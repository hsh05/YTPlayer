import { join } from 'node:path';
import { app } from 'electron';
import { is } from './env';

// Resolve from the app root (works for chunked main bundles and inside app.asar).
const outDir = (): string => join(app.getAppPath(), 'out');

export const preloadPath = (name: string): string => join(outDir(), 'preload', `${name}.cjs`);

/** Loads a renderer HTML entry in dev (vite server) or production (file). */
export function rendererUrl(entry: 'index' | 'mini' | 'botguard', hash = ''): { url?: string; file?: string; hash?: string } {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    return { url: `${process.env['ELECTRON_RENDERER_URL']}/${entry}.html${hash ? `#${hash}` : ''}` };
  }
  return { file: join(outDir(), 'renderer', `${entry}.html`), hash: hash || undefined };
}

export const resourcesPath = (...p: string[]): string =>
  is.dev ? join(app.getAppPath(), 'resources', ...p) : join(process.resourcesPath, 'resources', ...p);
