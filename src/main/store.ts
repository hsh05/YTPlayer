import Store from 'electron-store';
import { safeStorage } from 'electron';
import type { HotkeyAction, HotkeyBinding, PersistedQueue, Settings } from '@shared/types';

const defaultHotkeys: Record<HotkeyAction, HotkeyBinding> = {
  playPause: { accelerator: 'MediaPlayPause', enabled: true },
  next: { accelerator: 'MediaNextTrack', enabled: true },
  prev: { accelerator: 'MediaPreviousTrack', enabled: true },
  like: { accelerator: 'CommandOrControl+Shift+L', enabled: false },
  volumeUp: { accelerator: 'CommandOrControl+Shift+Up', enabled: false },
  volumeDown: { accelerator: 'CommandOrControl+Shift+Down', enabled: false },
  toggleMini: { accelerator: 'CommandOrControl+Shift+M', enabled: true },
  showApp: { accelerator: 'CommandOrControl+Shift+Y', enabled: true }
};

export const defaultSettings: Settings = {
  closeToTray: true,
  startWithWindows: false,
  startMinimized: false,
  zoom: 1,
  theme: 'dynamic',
  volume: 0.8,
  audioQuality: 'best',
  window: { width: 1280, height: 820, maximized: false },
  mini: {},
  discord: { enabled: true, hideWhenPaused: true, showButton: true },
  hotkeys: { enabled: true, bindings: defaultHotkeys },
  listenbrainz: { enabled: true },
  lastfm: { enabled: false },
  updates: { autoCheck: true },
  lyrics: { offsets: {} },
  account: { accountIndex: 0 }
};

interface Schema {
  settings: Settings;
  queue?: PersistedQueue;
  /** safeStorage-encrypted, base64. Never stored in plain text. */
  secrets: Record<string, string>;
}

const store = new Store<Schema>({
  name: 'ytplayer',
  defaults: { settings: defaultSettings, secrets: {} }
});

function merge<T>(base: T, over: unknown): T {
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return (over ?? base) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  if (over && typeof over === 'object') {
    for (const [k, v] of Object.entries(over)) out[k] = k in out ? merge(out[k], v) : v;
  }
  return out as T;
}

type Listener = (s: Settings, prev: Settings) => void;
const listeners = new Set<Listener>();

export function getSettings(): Settings {
  // Merge with defaults so new settings appear after upgrades.
  return merge(defaultSettings, store.get('settings'));
}

export function updateSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)): Settings {
  const prev = getSettings();
  const p = typeof patch === 'function' ? patch(prev) : patch;
  const next = merge(prev, p);
  store.set('settings', next);
  for (const l of listeners) l(next, prev);
  return next;
}

export function onSettings(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const queueStore = {
  get: (): PersistedQueue | undefined => store.get('queue'),
  set: (q: PersistedQueue): void => store.set('queue', q)
};

export const secrets = {
  available: (): boolean => safeStorage.isEncryptionAvailable(),
  get(key: string): string | undefined {
    const v = store.get('secrets')[key];
    if (!v) return undefined;
    try {
      return safeStorage.decryptString(Buffer.from(v, 'base64'));
    } catch {
      return undefined;
    }
  },
  set(key: string, value: string | undefined): void {
    const all = { ...store.get('secrets') };
    if (value === undefined) delete all[key];
    else {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('OS encryption is unavailable; refusing to store secret in plain text.');
      all[key] = safeStorage.encryptString(value).toString('base64');
    }
    store.set('secrets', all);
  }
};

export { store };
