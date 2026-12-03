// Proof-of-Origin token service. YouTube cuts off stream downloads after ~1 MB unless the
// request carries a WebPO token minted by BotGuard. We run BotGuard in a hidden, sandboxed
// Chromium window (a genuine browser environment) and mint a content-bound token per video.
import { BrowserWindow, ipcMain, session } from 'electron';
import { log } from './logger';
import { preloadPath, rendererUrl } from './paths';
import { CHROME_UA } from './env';

const ALLOWED_HOSTS = new Set(['jnn-pa.googleapis.com', 'www.google.com', 'www.youtube.com', 'music.youtube.com']);

let win: BrowserWindow | null = null;
let ready: Promise<BrowserWindow> | null = null;
const cache = new Map<string, { token: string; at: number }>();

ipcMain.handle('bg:fetch', async (e, url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => {
  if (!win || e.sender !== win.webContents) throw new Error('forbidden');
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`host not allowed: ${host}`);
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { ...init.headers, 'user-agent': CHROME_UA },
    body: init.body
  });
  return { status: res.status, body: await res.text() };
});

function load(): Promise<BrowserWindow> {
  if (ready) return ready;
  ready = (async () => {
    const ses = session.fromPartition('botguard'); // in-memory, no cookies from the user's account
    ses.setUserAgent(CHROME_UA);
    win = new BrowserWindow({
      show: false,
      width: 400,
      height: 300,
      webPreferences: {
        session: ses,
        preload: preloadPath('botguard'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false
      }
    });
    win.on('closed', () => {
      win = null;
      ready = null;
    });
    const target = rendererUrl('botguard');
    if (target.url) await win.loadURL(target.url);
    else await win.loadFile(target.file!);
    return win;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** Mint a WebPO token bound to `binding` (a video id, visitor id or data-sync id). Cached for 5 minutes per binding. */
export async function mintPoToken(binding: string): Promise<string> {
  const hit = cache.get(binding);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.token;
  const w = await load();
  const t0 = Date.now();
  const token: string = await w.webContents.executeJavaScript(`window.__mint(${JSON.stringify(binding)})`, true);
  log.info(`[potoken] minted for ${binding.slice(0, 12)}… in ${Date.now() - t0}ms`);
  cache.set(binding, { token, at: Date.now() });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return token;
}

export function warmUpPoToken(): void {
  load().catch((e) => log.warn('[potoken] warm-up failed', e));
}

export function disposePoToken(): void {
  win?.destroy();
}
