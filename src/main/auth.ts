// Google sign-in: the user signs in on Google's own pages inside a dedicated, persistent
// Chromium session. We never see the password; we only read the resulting youtube.com
// cookies, which youtubei.js turns into SAPISIDHASH-authenticated InnerTube requests.
import { BrowserWindow, session, type Session } from 'electron';
import { EventEmitter } from 'node:events';
import { CHROME_UA, NATIVE_UA } from './env';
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
    // Present as what we are. Google rejects sign-in when the user agent claims to be Chrome but the
    // browser's other signals don't match.
    win.webContents.setUserAgent(NATIVE_UA);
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
        scheduleRotation(0);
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

// ---------- keeping the session alive ----------
//
// Google's session cookies (__Secure-*PSIDTS, *SIDCC) are short-lived: an open YouTube tab renews
// them about every 10 minutes through accounts.youtube.com/RotateCookies. We make the same two
// requests from the app's Google session, so Chromium stores the new cookies itself.

const ROTATE_ORIGIN = 'https://accounts.youtube.com';
const ROTATE_PAGE = `${ROTATE_ORIGIN}/RotateCookiesPage?origin=${encodeURIComponent('https://music.youtube.com')}&yt_pid=1`;
const ROTATE_DEFAULT_S = 600;
const ROTATE_MAX_S = 3600;

let nextRotation = 0;
let rotateFailures = 0;
let rotating: Promise<boolean> | null = null;

/** Next renewal in `seconds`; 0 = at the next tick, with a clean slate (used after a new sign-in). */
function scheduleRotation(seconds: number): void {
  if (seconds === 0) rotateFailures = 0;
  nextRotation = Date.now() + seconds * 1000;
}

/** The page calls init('<token>', m, o, l, interval); the request body is [m, token, o, l], 0 → null. */
export function rotationBody(page: string): string | undefined {
  const m = page.match(/init\(\s*'(-?\d+)'\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (!m) return undefined;
  const num = (s: string): number | null => Number(s) || null;
  return JSON.stringify([num(m[2]), m[1], num(m[3]), num(m[4])]);
}

/** Seconds until the next renewal, from `)]}'\n[["identity.hfcr",600],…]`. */
export function rotationInterval(body: string): number {
  try {
    const rows = JSON.parse(body.replace(/^\)\]\}'\s*/, '')) as unknown[];
    const s = Number((rows.find((r) => Array.isArray(r) && r[0] === 'identity.hfcr') as unknown[] | undefined)?.[1]);
    if (s > 0) return Math.min(ROTATE_MAX_S, Math.max(60, s));
  } catch {
    /* unexpected answer: use the default */
  }
  return ROTATE_DEFAULT_S;
}

async function rotateOnce(): Promise<boolean> {
  const ses = googleSession();
  try {
    const page = await ses.fetch(ROTATE_PAGE, { credentials: 'include', signal: AbortSignal.timeout(15_000) });
    if (!page.ok) throw new Error(`RotateCookiesPage answered ${page.status}`);
    const body = rotationBody(await page.text());
    if (!body) throw new Error('RotateCookiesPage had no token');
    const res = await ses.fetch(`${ROTATE_ORIGIN}/RotateCookies`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json', origin: ROTATE_ORIGIN, referer: `${ROTATE_ORIGIN}/RotateCookiesPage` },
      body,
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) throw new Error(`RotateCookies answered ${res.status}`);
    const seconds = rotationInterval(await res.text());
    if (!(await captureCookies())) throw new Error('no sign-in cookies left');
    await ses.cookies.flushStore();
    rotateFailures = 0;
    scheduleRotation(seconds);
    log.info(`[auth] cookies renewed, next in ${seconds} s`);
    return true;
  } catch (e) {
    // Offline, throttled or refused: wait longer each time. Whether the session is really dead is
    // decided by YouTube's answers (see authed() in ytm.ts), not here.
    const seconds = Math.min(ROTATE_MAX_S, 60 * 2 ** rotateFailures++);
    scheduleRotation(seconds);
    log.warn(`[auth] cookie renewal failed, retrying in ${seconds} s: ${(e as Error).message}`);
    return false;
  }
}

/** Renews the short-lived cookies, one renewal at a time. */
function rotateCookies(): Promise<boolean> {
  return (rotating ??= rotateOnce().finally(() => (rotating = null)));
}

/** Checks every 30 s whether a renewal is due, which also catches up after the PC was asleep. */
export function startSessionKeepAlive(): void {
  setInterval(() => {
    if (getCookie() && !signInWin && !rotating && Date.now() >= nextRotation) void rotateCookies();
  }, 30_000);
}

/**
 * Recovery after YouTube answered as signed out: renew the cookies, then load music.youtube.com in
 * the same session so Google can also sign back in by itself, and re-capture. Returns false if there
 * are no sign-in cookies left.
 */
export async function refreshSession(): Promise<boolean> {
  if (!getCookie()) return false;
  await rotateCookies();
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
  await rotating; // a renewal of the old session must not write into the new one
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
  scheduleRotation(0);
  log.info(`[auth] imported browser session (${cookies.size} cookies)`);
  // Chrome ties some sessions to a key in the PC's security chip; copies of those can't be renewed.
  if ([...cookies.keys()].some((n) => /PSIDRTS$/.test(n))) log.warn('[auth] this session looks locked to the browser it came from, it may expire within hours');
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
  await rotating; // or it would save the cookies again
  secrets.set(COOKIE_KEY, undefined);
  await googleSession().clearStorageData();
  if (emit) authEvents.emit('changed');
}
