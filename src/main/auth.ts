// Google sign-in: the user signs in on Google's own pages inside a dedicated, persistent
// Chromium session. We never see the password; we only read the resulting youtube.com
// cookies, which youtubei.js turns into SAPISIDHASH-authenticated InnerTube requests.
import { BrowserWindow, session, type Session } from 'electron';
import { EventEmitter } from 'node:events';
import { CHROME_UA } from './env';
import { log } from './logger';
import { secrets } from './store';

const PARTITION = 'persist:google';
const COOKIE_KEY = 'ytm_cookie';
const SIGNIN_URL =
  'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=' +
  encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=https://music.youtube.com/');

export const authEvents = new EventEmitter();

let ses: Session | null = null;
export function googleSession(): Session {
  if (!ses) {
    ses = session.fromPartition(PARTITION);
    ses.setUserAgent(CHROME_UA);
    // Strip the Electron client hints Google uses to flag embedded browsers.
    ses.webRequest.onBeforeSendHeaders((details, cb) => {
      const h = details.requestHeaders;
      for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k) && /Electron/i.test(h[k])) delete h[k];
      cb({ requestHeaders: h });
    });
  }
  return ses;
}

async function readCookieHeader(): Promise<string | undefined> {
  const cookies = await googleSession().cookies.get({ url: 'https://music.youtube.com' });
  const names = new Set(cookies.map((c) => c.name));
  if (!names.has('SAPISID') && !names.has('__Secure-3PAPISID')) return undefined;
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** Cookie header for youtubei.js, from the encrypted store. */
export function getCookie(): string | undefined {
  return secrets.get(COOKIE_KEY);
}

async function captureCookies(): Promise<boolean> {
  const header = await readCookieHeader();
  if (!header) return false;
  secrets.set(COOKIE_KEY, header);
  return true;
}

let signInWin: BrowserWindow | null = null;

export type SignInResult = 'ok' | 'cancelled' | 'blocked';

/**
 * Opens Google's sign-in page. Resolves 'ok' once YouTube Music cookies exist, or 'blocked' if
 * Google refuses the embedded window ("This browser or app may not be secure").
 */
export function signIn(parent?: BrowserWindow): Promise<SignInResult> {
  if (signInWin) {
    signInWin.focus();
    return Promise.resolve('cancelled');
  }
  return new Promise((resolve) => {
    let done = false;
    const win = new BrowserWindow({
      width: 500,
      height: 720,
      parent,
      modal: false,
      title: 'Sign in to YouTube Music',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: { session: googleSession(), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    signInWin = win;
    // Popups (e.g. "Try another way") stay in the same session but can't open arbitrary windows.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\/([a-z0-9-]+\.)*(google|youtube)\.com\//.test(url)) void win.loadURL(url);
      return { action: 'deny' };
    });
    const check = async (url: string): Promise<void> => {
      if (done) return;
      if (/^https:\/\/accounts\.google\.com\/.*signin\/rejected/.test(url)) {
        done = true;
        log.warn('[auth] Google rejected the embedded sign-in window');
        resolve('blocked');
        // Leave Google's explanation up briefly, then close.
        setTimeout(() => !win.isDestroyed() && win.close(), 2500);
        return;
      }
      if (!url.startsWith('https://music.youtube.com')) return;
      if (await captureCookies()) {
        done = true;
        log.info('[auth] signed in');
        authEvents.emit('changed');
        resolve('ok');
        win.close();
      }
    };
    win.webContents.on('did-navigate', (_e, url) => void check(url));
    win.webContents.on('did-navigate-in-page', (_e, url) => void check(url));
    win.on('closed', () => {
      signInWin = null;
      if (!done) resolve('cancelled');
    });
    void win.loadURL(SIGNIN_URL);
  });
}

/**
 * Google rotates some session cookies (e.g. __Secure-1PSIDTS). Loading music.youtube.com in the
 * same session lets Chromium refresh them, then we re-capture. Returns false if signed out.
 */
export async function refreshSession(): Promise<boolean> {
  if (!getCookie()) return false;
  const win = new BrowserWindow({
    show: false,
    webPreferences: { session: googleSession(), contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true }
  });
  win.webContents.setAudioMuted(true);
  try {
    await Promise.race([win.loadURL('https://music.youtube.com/'), new Promise((r) => setTimeout(r, 20_000))]);
    await new Promise((r) => setTimeout(r, 3000));
  } catch (e) {
    log.warn('[auth] refresh load failed', e);
  } finally {
    win.destroy();
  }
  const ok = await captureCookies();
  log.info(`[auth] session refresh: ${ok ? 'ok' : 'signed out'}`);
  return ok;
}

// ---------- import a session from the user's own browser ----------

/**
 * Pulls a cookie list out of whatever the user pasted: a full request-headers block, a single
 * "cookie: …" line, a "Copy as cURL" command, a bare "a=b; c=d" string, or a JSON cookie export
 * (array of {name, value}).
 */
export function parsePastedCookies(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const t = text.trim();
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      const j = JSON.parse(t) as unknown;
      const list = Array.isArray(j) ? j : ((j as { cookies?: unknown[] }).cookies ?? []);
      for (const c of list as { name?: unknown; value?: unknown; domain?: unknown }[]) {
        if (typeof c?.name !== 'string' || typeof c.value !== 'string') continue;
        if (typeof c.domain === 'string' && !/youtube\.com$/i.test(c.domain.replace(/^\./, ''))) continue;
        out.set(c.name, c.value);
      }
      return out;
    } catch {
      /* not JSON, fall through */
    }
  }
  let raw: string | undefined;
  // "Copy as cURL": -H 'cookie: …' / -H "cookie: …" / -b '…' (cmd.exe variant uses ^" quoting)
  const curl = t.match(/(?:-H|--header)\s+\^?["']cookie:\s*([\s\S]*?)\^?["'](?:\s|$)/i) ?? t.match(/(?:-b|--cookie)\s+\^?["']([\s\S]*?)\^?["'](?:\s|$)/i);
  if (curl) raw = curl[1].replace(/\^(.)/g, '$1');
  if (!raw) {
    // Headers block: the line after a lone "cookie" line (Chrome's raw view) or "cookie: …"
    const lines = t.split(/\r?\n/);
    for (let i = 0; i < lines.length && !raw; i++) {
      const m = lines[i].match(/^\s*cookie\s*:\s*(.*)$/i);
      if (m && m[1].trim()) raw = m[1];
      else if (/^\s*cookie\s*:?\s*$/i.test(lines[i]) && lines[i + 1]) raw = lines[i + 1];
    }
  }
  if (!raw && /^[^\s=;]+=[^;]*(;\s*[^\s=;]+=[^;]*)*;?$/.test(t.replace(/\r?\n/g, ''))) raw = t.replace(/\r?\n/g, '');
  for (const part of (raw ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (/^[\w.$!#%&'*+^`|~-]+$/.test(name)) out.set(name, part.slice(i + 1).trim());
  }
  return out;
}

export const hasAuthCookie = (c: Map<string, string>): boolean => c.has('SAPISID') || c.has('__Secure-3PAPISID');

/**
 * Stores a pasted browser session: puts the cookies into the app's Google session (so the hidden
 * refresh keeps them current) and saves the header encrypted. Returns the previous header so the
 * caller can roll back if YouTube rejects the new one.
 */
export async function importSession(cookies: Map<string, string>): Promise<{ previous: string | undefined }> {
  if (!hasAuthCookie(cookies)) throw new Error('That text has no YouTube sign-in cookies (SAPISID). Copy the headers of a music.youtube.com request while signed in.');
  const previous = getCookie();
  const ses = googleSession();
  await ses.clearStorageData({ storages: ['cookies'] });
  const expirationDate = Math.floor(Date.now() / 1000) + 400 * 24 * 3600;
  for (const [name, value] of cookies) {
    // __Host- cookies must not carry a Domain; everything else is shared across *.youtube.com.
    const host = name.startsWith('__Host-');
    await ses.cookies
      .set({ url: 'https://music.youtube.com/', name, value, path: '/', secure: true, expirationDate, ...(host ? {} : { domain: '.youtube.com' }) })
      .catch((e) => log.warn(`[auth] could not set cookie ${name}: ${(e as Error).message}`));
  }
  secrets.set(COOKIE_KEY, [...cookies].map(([n, v]) => `${n}=${v}`).join('; '));
  log.info(`[auth] imported browser session (${cookies.size} cookies)`);
  return { previous };
}

/** Puts back the session that was active before a failed import. */
export async function restoreSession(previous: string | undefined): Promise<void> {
  if (!previous) {
    await signOut(false);
    return;
  }
  await importSession(parsePastedCookies(previous)).catch(() => undefined);
}

export async function signOut(emit = true): Promise<void> {
  secrets.set(COOKIE_KEY, undefined);
  await googleSession().clearStorageData();
  if (emit) authEvents.emit('changed');
}
