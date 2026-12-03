// Themes: built-ins + user themes in %APPDATA%/YTPlayer/themes/<name>.json (+ optional .css), hot-reloaded.
import { app, dialog, nativeImage, net, shell, BrowserWindow } from 'electron';
import { promises as fs, watch, mkdirSync, type FSWatcher } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import type { ThemeInfo, ThemeManifest } from '@shared/types';
import { log } from './logger';

export const themesDir = (): string => join(app.getPath('userData'), 'themes');

const BUILT_IN: ThemeManifest[] = [
  { id: 'dynamic', name: 'Dynamic', author: 'YTPlayer', dynamic: true, variables: {} },
  { id: 'dark', name: 'Dark', author: 'YTPlayer', variables: {} },
  {
    id: 'amoled',
    name: 'AMOLED',
    author: 'YTPlayer',
    variables: {
      '--bg': '#000000',
      '--bg-elev': 'rgba(10, 10, 14, 0.72)',
      '--bg-elev-strong': 'rgba(12, 12, 16, 0.94)',
      '--backdrop-art-opacity': '0',
      '--backdrop-gradient': 'none',
      '--backdrop-dim': 'transparent'
    }
  },
  {
    id: 'light',
    name: 'Light',
    author: 'YTPlayer',
    variables: {
      '--bg': '#f3f3f8',
      '--bg-elev': 'rgba(255, 255, 255, 0.6)',
      '--bg-elev-strong': 'rgba(255, 255, 255, 0.9)',
      '--surface-hover': 'rgba(10, 10, 30, 0.05)',
      '--surface-active': 'rgba(10, 10, 30, 0.09)',
      '--border': 'rgba(10, 10, 30, 0.09)',
      '--border-strong': 'rgba(10, 10, 30, 0.18)',
      '--text': '#14141f',
      '--text-dim': '#4c4c63',
      '--text-faint': '#85859a',
      '--accent': '#6a52ff',
      '--accent-2': '#00a89a',
      '--accent-contrast': '#ffffff',
      '--backdrop-art-opacity': '0.35',
      '--backdrop-dim': 'rgba(243, 243, 248, 0.6)',
      '--backdrop-gradient':
        'radial-gradient(1200px 800px at 15% 10%, rgba(106, 82, 255, 0.10), transparent 60%), radial-gradient(900px 700px at 90% 90%, rgba(0, 168, 154, 0.08), transparent 60%)',
      '--shadow': '0 10px 40px rgba(20, 20, 60, 0.14)'
    }
  }
];

const VAR_NAME = /^--[a-z0-9-]{1,40}$/i;
// Values may not pull in remote resources or break out of the declaration.
const SAFE_VALUE = (v: string): boolean => v.length < 600 && !/url\s*\(|@import|expression|[{};<>]/i.test(v);

function validate(raw: unknown, fallbackId: string): ThemeManifest {
  const m = raw as Partial<ThemeManifest>;
  if (!m || typeof m !== 'object') throw new Error('manifest must be a JSON object');
  if (typeof m.name !== 'string' || !m.name.trim()) throw new Error('"name" is required');
  const variables: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.variables ?? {})) {
    if (VAR_NAME.test(k) && typeof v === 'string' && SAFE_VALUE(v)) variables[k] = v;
    else log.warn(`[themes] ${fallbackId}: ignored variable ${k}`);
  }
  return {
    id: `user:${typeof m.id === 'string' && /^[\w-]{1,60}$/.test(m.id) ? m.id : fallbackId}`,
    name: m.name.trim().slice(0, 60),
    author: typeof m.author === 'string' ? m.author.slice(0, 60) : undefined,
    variables,
    dynamic: !!m.dynamic,
    css: typeof m.css === 'string' && /^[\w.-]+\.css$/.test(m.css) ? m.css : undefined
  };
}

/** Strips anything in theme CSS that could load remote content. */
const sanitizeCss = (css: string): string =>
  css.replace(/@import[^;]*;?/gi, '/* @import removed */').replace(/url\s*\(\s*(['"]?)(?!data:)[^)]*\)/gi, 'none');

let cache: ThemeInfo[] | null = null;

export async function listThemes(): Promise<ThemeInfo[]> {
  if (cache) return cache;
  const out: ThemeInfo[] = BUILT_IN.map((t) => ({ ...t, builtIn: true }));
  try {
    for (const f of await fs.readdir(themesDir())) {
      if (extname(f).toLowerCase() !== '.json') continue;
      const p = join(themesDir(), f);
      try {
        const m = validate(JSON.parse(await fs.readFile(p, 'utf8')), basename(f, '.json'));
        let cssText: string | undefined;
        if (m.css) cssText = sanitizeCss(await fs.readFile(join(themesDir(), m.css), 'utf8').catch(() => ''));
        out.push({ ...m, builtIn: false, cssText });
      } catch (e) {
        log.warn(`[themes] skipped ${f}: ${(e as Error).message}`);
      }
    }
  } catch {
    /* folder missing */
  }
  cache = out;
  return out;
}

export async function importTheme(parent?: BrowserWindow): Promise<ThemeInfo | null> {
  const opts = { title: 'Import theme', filters: [{ name: 'Theme manifest', extensions: ['json'] }], properties: ['openFile' as const] };
  const r = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const m = validate(JSON.parse(await fs.readFile(src, 'utf8')), basename(src, '.json'));
  await fs.mkdir(themesDir(), { recursive: true });
  await fs.copyFile(src, join(themesDir(), basename(src)));
  if (m.css) await fs.copyFile(join(dirname(src), m.css), join(themesDir(), m.css)).catch(() => log.warn(`[themes] css file ${m.css} not found next to manifest`));
  cache = null;
  const all = await listThemes();
  return all.find((t) => t.id === m.id) ?? null;
}

export const openThemesFolder = async (): Promise<void> => {
  mkdirSync(themesDir(), { recursive: true });
  await shell.openPath(themesDir());
};

let watcher: FSWatcher | undefined;
export function watchThemes(onChange: (t: ThemeInfo[]) => void): void {
  mkdirSync(themesDir(), { recursive: true });
  let t: NodeJS.Timeout | undefined;
  try {
    watcher = watch(themesDir(), () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        cache = null;
        onChange(await listThemes());
      }, 200);
    });
  } catch (e) {
    log.warn('[themes] watch failed', e);
  }
}
export const stopWatchingThemes = (): void => watcher?.close();

// ---------- dynamic accent from album art ----------

const IMG_HOSTS = /(^|\.)(googleusercontent\.com|ggpht\.com|ytimg\.com)$/;
const colorCache = new Map<string, { accent: string; dark: string } | null>();

export async function artColor(url: string): Promise<{ accent: string; dark: string } | null> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !IMG_HOSTS.test(u.hostname)) throw new Error('unsupported image host');
  if (colorCache.has(url)) return colorCache.get(url)!;
  let result: { accent: string; dark: string } | null = null;
  try {
    // Public CDN image; the default session carries no Google cookies.
    const res = await net.fetch(url, { credentials: 'omit' } as RequestInit);
    const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer())).resize({ width: 32, height: 32, quality: 'good' });
    result = dominant(img.toBitmap());
  } catch (e) {
    log.warn('[themes] artColor failed', String(e));
  }
  if (colorCache.size > 200) colorCache.clear();
  colorCache.set(url, result);
  return result;
}

function dominant(bgra: Buffer): { accent: string; dark: string } | null {
  // Weighted hue histogram favouring saturated, mid-bright pixels.
  const bins = new Array(36).fill(0).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 3 < bgra.length; i += 4) {
    const b = bgra[i], g = bgra[i + 1], r = bgra[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);
    if (l < 0.12 || l > 0.92) continue;
    const w = s * s * (1 - Math.abs(l - 0.5) * 1.4);
    if (w <= 0.01) continue;
    const bin = bins[Math.floor(h * 36) % 36];
    bin.w += w;
    bin.r += r * w;
    bin.g += g * w;
    bin.b += b * w;
  }
  const score = (i: number): number => bins[i].w + 0.5 * (bins[(i + 35) % 36].w + bins[(i + 1) % 36].w);
  let bestI = 0;
  for (let i = 1; i < 36; i++) if (score(i) > score(bestI)) bestI = i;
  const best = bins[bestI];
  if (best.w < 0.5) return null; // greyscale art: keep the theme's default accent
  const [h, s] = rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
  return { accent: hslToHex(h, Math.min(1, Math.max(0.55, s)), 0.66), dark: hslToHex(h, Math.min(0.5, s), 0.07) };
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number): string => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
