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

/** Opens Google's sign-in page. Resolves true once YouTube Music cookies exist. */
export function signIn(parent?: BrowserWindow): Promise<boolean> {
  if (signInWin) {
    signInWin.focus();
    return Promise.resolve(false);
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
      if (done || !url.startsWith('https://music.youtube.com')) return;
      if (await captureCookies()) {
        done = true;
        log.info('[auth] signed in');
        authEvents.emit('changed');
        resolve(true);
        win.close();
      }
    };
    win.webContents.on('did-navigate', (_e, url) => void check(url));
    win.webContents.on('did-navigate-in-page', (_e, url) => void check(url));
    win.on('closed', () => {
      signInWin = null;
      if (!done) resolve(false);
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

export async function signOut(): Promise<void> {
  secrets.set(COOKIE_KEY, undefined);
  await googleSession().clearStorageData();
  authEvents.emit('changed');
}
