// Registers IPC handlers. Every handler validates its inputs; renderers are untrusted.
import { BrowserWindow, ipcMain, shell, app, type IpcMainInvokeEvent } from 'electron';
import type { LikeStatus, PersistedQueue, PlayerCommand, PlayerState, Settings, Track } from '@shared/types';
import * as ytm from './ytm';
import { authEvents, signIn, signOut } from './auth';
import { hub } from './player-hub';
import { getSettings, onSettings, queueStore, updateSettings } from './store';
import { log, logsDir } from './logger';
import { mainWindow } from './windows';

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
    const ok = await signIn(mainWindow() ?? undefined);
    if (ok) ytm.resetClient();
    return ok;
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

  // app
  handle('app:info', () => ({
    version: app.getVersion(),
    logsPath: logsDir(),
    themesPath: '',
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
