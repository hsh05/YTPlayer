// Registers IPC handlers. Every handler validates its inputs; renderers are untrusted.
import { BrowserWindow, ipcMain, shell, app, type IpcMainInvokeEvent } from 'electron';
import type { LikeStatus, PersistedQueue, PlayerCommand, PlayerState, Settings, Track } from '@shared/types';
import * as ytm from './ytm';
import { authEvents, importSession, parsePastedCookies, restoreSession, signIn, signOut } from './auth';
import { hub } from './player-hub';
import { getSettings, onSettings, queueStore, updateSettings } from './store';
import { log, logsDir } from './logger';
import { mainWindow, showMain } from './windows';
import { getLyrics } from './lyrics';
import { artColor, importTheme, listThemes, openThemesFolder, themesDir } from './themes';
import { closeMini, toggleMini } from './mini';
import { hotkeyStatus, suspendHotkeys } from './hotkeys';
import * as scrobble from './scrobble';
import * as updater from './updater';

const str = (v: unknown, max = 500): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('invalid argument');
  return v;
};
const id = (v: unknown): string => {
  const s = str(v, 200);
  if (!/^[\w-]+$/.test(s)) throw new Error('invalid id');
  return s;
};
const ids = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 500) throw new Error('invalid ids');
  return v.map(id);
};

type Handler = (e: IpcMainInvokeEvent, ...args: any[]) => unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
export function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (e, ...args) => {
    try {
      return await fn(e, ...args);
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err);
      if (msg !== 'SESSION_EXPIRED') log.warn(`[ipc] ${channel} failed:`, msg);
      throw err;
    }
  });
}

export function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, ...args);
  }
}

export function registerCoreIpc(): void {
  // auth
  handle('auth:state', () => ytm.authState());
  handle('auth:signIn', async () => {
    const r = await signIn(mainWindow() ?? undefined);
    if (r === 'ok') {
      // signIn() already announced the change, but before the old client (and its "expired" flag)
      // was dropped: announce again so the banner goes away.
      ytm.resetClient();
      authEvents.emit('changed');
    }
    return r;
  });
  // Sign in with a session copied from the user's own browser. The pasted text stays in main;
  // only the cookies are kept (encrypted) and they're only ever sent to Google/YouTube.
  handle('auth:importSession', async (_e, text: unknown) => {
    if (typeof text !== 'string' || text.length > 200_000) throw new Error('Paste the copied request headers.');
    const { previous } = await importSession(parsePastedCookies(text));
    ytm.resetClient();
    const accounts = await ytm.listAccounts().catch((e) => {
      log.warn('[auth] imported session check failed', String(e));
      return [];
    });
    if (!accounts.length) {
      await restoreSession(previous);
      ytm.resetClient();
      throw new Error('YouTube didn’t accept that session. Make sure you copied it while signed in, from a music.youtube.com request.');
    }
    authEvents.emit('changed');
    return true;
  });
  handle('auth:signOut', async () => {
    await signOut();
    ytm.resetClient();
  });
  handle('auth:accounts', () => ytm.listAccounts());
  handle('auth:selectAccount', async (_e, a: { accountIndex: number; pageId?: string }) => {
    if (typeof a?.accountIndex !== 'number') throw new Error('invalid account');
    await ytm.selectAccount({ accountIndex: a.accountIndex, pageId: a.pageId ? id(a.pageId) : undefined });
    authEvents.emit('changed');
  });
  authEvents.on('changed', async () => broadcast('auth:changed', await ytm.authState()));

  // music
  handle('music:home', () => ytm.home());
  handle('music:search', (_e, q) => ytm.search(str(q)));
  handle('music:suggestions', (_e, q) => ytm.searchSuggestions(str(q)));
  handle('music:library', () => ytm.library());
  handle('music:playlist', (_e, pid) => ytm.playlist(id(pid)));
  handle('music:album', (_e, aid) => ytm.album(id(aid)));
  handle('music:artist', (_e, aid) => ytm.artist(id(aid)));
  handle('music:upNext', (_e, vid, pid) => ytm.upNext(id(vid), pid ? id(pid) : undefined));
  handle('music:editablePlaylists', () => ytm.editablePlaylists());
  handle('music:likeStatus', (_e, vid) => ytm.likeStatus(id(vid)));
  handle('music:rate', (_e, vid, status: LikeStatus) => {
    if (!['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(status)) throw new Error('invalid status');
    return ytm.rate(id(vid), status);
  });
  handle('music:addToPlaylist', (_e, pid, vids) => ytm.addToPlaylist(id(pid), ids(vids)));
  handle('music:removeFromPlaylist', (_e, pid, vids) => ytm.removeFromPlaylist(id(pid), ids(vids)));
  handle('music:createPlaylist', (_e, title, vids) => ytm.createPlaylist(str(title, 150), ids(vids ?? [])));

  // player
  handle('player:resolve', (_e, vid, fresh) => ytm.resolveStream(id(vid), !!fresh));
  handle('player:trackMeta', (_e, vid) => ytm.trackMeta(id(vid)));
  handle('player:reportPlayback', (_e, vid) => ytm.reportPlayback(id(vid)));
  handle('player:reportWatchTime', (_e, vid, sec) => ytm.reportWatchTime(id(vid), Number(sec) || 0));
  handle('player:loadQueue', () => queueStore.get());
  handle('player:current', () => ({ ...hub.state, position: hub.position(), at: Date.now() }));
  ipcMain.on('player:publish', (e, s: PlayerState) => {
    if (e.sender !== mainWindow()?.webContents || !s || typeof s !== 'object') return;
    hub.publish(s);
  });
  ipcMain.on('player:command', (_e, cmd: PlayerCommand) => {
    if (cmd && typeof cmd.type === 'string') hub.command(cmd);
  });
  ipcMain.on('player:saveQueue', (e, q: PersistedQueue) => {
    if (e.sender !== mainWindow()?.webContents || !Array.isArray(q?.tracks)) return;
    queueStore.set({ ...q, tracks: q.tracks.slice(0, 2000) as Track[] });
  });

  // settings
  handle('settings:get', () => getSettings());
  handle('settings:set', (_e, patch: Partial<Settings>) => {
    if (!patch || typeof patch !== 'object') throw new Error('invalid settings');
    return updateSettings(patch);
  });
  onSettings((s) => broadcast('settings:changed', s));

  // lyrics
  handle('lyrics:get', (_e, t: Track, dur) => {
    if (!t || typeof t !== 'object') throw new Error('invalid track');
    id(t.videoId);
    str(t.title);
    return getLyrics(t, Number(dur) || 0);
  });
  handle('lyrics:setOffset', (_e, vid, off) => {
    const v = id(vid);
    const o = Math.max(-30, Math.min(30, Math.round((Number(off) || 0) * 2) / 2));
    updateSettings((s) => {
      const offsets = { ...s.lyrics.offsets };
      if (o === 0) delete offsets[v];
      else offsets[v] = o;
      return { lyrics: { offsets } };
    });
  });

  // themes
  handle('themes:list', () => listThemes());
  handle('themes:import', () => importTheme(mainWindow() ?? undefined));
  handle('themes:openFolder', () => openThemesFolder());
  handle('themes:artColor', (_e, url) => artColor(str(url, 2000)));

  // scrobbling
  handle('scrobble:status', () => scrobble.scrobbleStatus());
  handle('scrobble:setListenBrainzToken', (_e, token) => scrobble.setListenBrainzToken(str(token, 200)));
  handle('scrobble:clearListenBrainz', () => scrobble.clearListenBrainz());
  handle('scrobble:setLastfmCredentials', (_e, k, sec) => scrobble.setLastfmCredentials(str(k, 100), str(sec, 100)));
  handle('scrobble:connectLastfm', () => scrobble.connectLastfm());
  handle('scrobble:clearLastfm', () => scrobble.clearLastfm());

  // hotkeys
  handle('hotkeys:status', () => hotkeyStatus());
  handle('hotkeys:suspend', (_e, on) => suspendHotkeys(!!on));

  // updates
  handle('updates:status', () => updater.updateStatus());
  handle('updates:check', () => updater.check());
  handle('updates:install', () => updater.installUpdate());

  // windows + zoom
  handle('app:toggleMini', () => toggleMini());
  handle('app:closeMini', () => closeMini());
  handle('app:showMain', () => showMain());
  handle('app:setFullScreen', (e, on) => {
    const w = mainWindow();
    if (!w || e.sender !== w.webContents || typeof on !== 'boolean') throw new Error('invalid argument');
    w.setFullScreen(on);
    return on;
  });
  handle('app:zoom', (_e, d) => {
    const cur = getSettings().zoom;
    const steps = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    let z = cur;
    if (d === 'reset') z = 1;
    else if (d === 'in') z = steps.find((x) => x > cur + 0.001) ?? 2;
    else if (d === 'out') z = [...steps].reverse().find((x) => x < cur - 0.001) ?? 0.5;
    else if (typeof d === 'number' && Number.isFinite(d)) z = Math.round(Math.max(0.5, Math.min(2, d)) * 100) / 100;
    else throw new Error('invalid zoom');
    updateSettings({ zoom: z });
    return z;
  });
  onSettings((s, prev) => {
    if (s.zoom !== prev.zoom) {
      mainWindow()?.webContents.setZoomFactor(s.zoom);
      broadcast('app:zoom', s.zoom);
    }
  });

  // app
  handle('app:info', () => ({
    version: app.getVersion(),
    logsPath: logsDir(),
    themesPath: themesDir(),
    isDev: !app.isPackaged
  }));
  handle('app:openLogs', () => shell.openPath(logsDir()));
  handle('app:openExternal', (_e, url) => {
    const u = new URL(str(url, 2000));
    if (u.protocol !== 'https:') throw new Error('only https links');
    return shell.openExternal(u.href);
  });
  ipcMain.on('app:logError', (_e, msg) => log.error('[renderer]', String(msg).slice(0, 4000)));
  ipcMain.on('app:setTitleBar', (e, c: { color: string; symbolColor: string }) => {
    const w = mainWindow();
    if (!w || e.sender !== w.webContents) return;
    const hex = /^#[0-9a-f]{6,8}$/i;
    if (hex.test(c?.color) && hex.test(c?.symbolColor)) w.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: 40 });
  });
}
