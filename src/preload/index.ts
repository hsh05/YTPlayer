// Typed bridge. Each namespace method maps to an IPC channel named `${ns}:${method}`.
// Methods starting with `on` subscribe to push events; the names in SEND are fire-and-forget.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { YtpApi } from '@shared/api';

const SEND = new Set(['player:publish', 'player:command', 'player:saveQueue', 'app:setTitleBar', 'app:logError']);

const EVENTS: Record<string, string> = {
  'auth:onChanged': 'auth:changed',
  'player:onCommand': 'player:command',
  'player:onState': 'player:state',
  'settings:onChanged': 'settings:changed',
  'themes:onChanged': 'themes:changed',
  'scrobble:onStatus': 'scrobble:status',
  'updates:onStatus': 'updates:status',
  'app:onZoom': 'app:zoom',
  'app:onNavigate': 'app:navigate',
  'app:onFullScreen': 'app:fullScreen'
};

const SHAPE: Record<keyof YtpApi, string[]> = {
  auth: ['state', 'signIn', 'importSession', 'signOut', 'accounts', 'selectAccount', 'onChanged'],
  music: [
    'home', 'search', 'suggestions', 'library', 'playlist', 'album', 'artist', 'upNext', 'editablePlaylists',
    'likeStatus', 'rate', 'addToPlaylist', 'removeFromPlaylist', 'createPlaylist'
  ],
  player: [
    'resolve', 'trackMeta', 'reportPlayback', 'reportWatchTime', 'publish', 'command', 'saveQueue', 'loadQueue',
    'onCommand', 'onState', 'current'
  ],
  lyrics: ['get', 'setOffset'],
  settings: ['get', 'set', 'onChanged'],
  themes: ['list', 'import', 'openFolder', 'onChanged', 'artColor'],
  scrobble: ['status', 'setListenBrainzToken', 'clearListenBrainz', 'setLastfmCredentials', 'connectLastfm', 'clearLastfm', 'onStatus'],
  hotkeys: ['status', 'suspend'],
  updates: ['status', 'check', 'install', 'onStatus'],
  app: [
    'info', 'openLogs', 'openExternal', 'toggleMini', 'showMain', 'closeMini', 'setTitleBar', 'zoom', 'onZoom',
    'onNavigate', 'logError', 'setFullScreen', 'onFullScreen'
  ]
};

const api: Record<string, Record<string, unknown>> = {};
for (const [ns, methods] of Object.entries(SHAPE)) {
  api[ns] = {};
  for (const m of methods) {
    const key = `${ns}:${m}`;
    if (EVENTS[key]) {
      const channel = EVENTS[key];
      api[ns][m] = (cb: (...a: unknown[]) => void) => {
        const l = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...args);
        ipcRenderer.on(channel, l);
        return () => ipcRenderer.removeListener(channel, l);
      };
    } else if (SEND.has(key)) {
      api[ns][m] = (...args: unknown[]) => ipcRenderer.send(key, ...args);
    } else {
      api[ns][m] = (...args: unknown[]) => ipcRenderer.invoke(key, ...args);
    }
  }
}

contextBridge.exposeInMainWorld('ytp', api);
