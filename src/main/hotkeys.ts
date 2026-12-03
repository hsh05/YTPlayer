// Global shortcuts, user-configurable. Conflicts are detected both within our own bindings and
// against other apps (globalShortcut.register returns false when the combination is taken).
import { globalShortcut } from 'electron';
import type { HotkeyAction, HotkeyStatus, Settings } from '@shared/types';
import { hub } from './player-hub';
import { getSettings, onSettings } from './store';
import { toggleMain } from './windows';
import { toggleMini } from './mini';
import { log } from './logger';

const actions: Record<HotkeyAction, () => void> = {
  playPause: () => hub.command({ type: 'toggle' }),
  next: () => hub.command({ type: 'next' }),
  prev: () => hub.command({ type: 'prev' }),
  like: () => hub.command({ type: 'like' }),
  volumeUp: () => hub.command({ type: 'volumeStep', delta: 0.05 }),
  volumeDown: () => hub.command({ type: 'volumeStep', delta: -0.05 }),
  toggleMini: () => toggleMini(),
  showApp: () => toggleMain()
};

let status = {} as Record<HotkeyAction, HotkeyStatus>;
let suspended = false;

/** Media keys are owned by Windows' media controls (SMTC); registering them too would double-toggle. */
export const isMediaKey = (acc: string): boolean => /(^|\+)(Media\w+|VolumeUp|VolumeDown|VolumeMute)$/i.test(acc);

function apply(s: Settings): void {
  globalShortcut.unregisterAll();
  status = {} as Record<HotkeyAction, HotkeyStatus>;
  const seen = new Map<string, HotkeyAction>();
  for (const [action, b] of Object.entries(s.hotkeys.bindings) as [HotkeyAction, { accelerator: string; enabled: boolean }][]) {
    if (!actions[action]) continue;
    if (!s.hotkeys.enabled || !b.enabled || !b.accelerator) {
      status[action] = 'disabled';
      continue;
    }
    const norm = b.accelerator.toLowerCase().replace(/commandorcontrol|cmdorctrl/g, 'ctrl');
    if (isMediaKey(b.accelerator)) {
      status[action] = 'invalid';
      continue;
    }
    if (seen.has(norm)) {
      status[action] = 'duplicate';
      status[seen.get(norm)!] = 'duplicate';
      continue;
    }
    seen.set(norm, action);
    if (suspended) {
      status[action] = 'ok';
      continue;
    }
    try {
      status[action] = globalShortcut.register(b.accelerator, actions[action]) ? 'ok' : 'failed';
    } catch {
      status[action] = 'invalid';
    }
    if (status[action] === 'failed') log.warn(`[hotkeys] ${b.accelerator} (${action}) is in use by another app`);
  }
}

export function initHotkeys(): void {
  apply(getSettings());
  onSettings((s, prev) => {
    if (JSON.stringify(s.hotkeys) !== JSON.stringify(prev.hotkeys)) apply(s);
  });
}

export const hotkeyStatus = (): Record<HotkeyAction, HotkeyStatus> => status;

/** While the settings page records a new shortcut, release ours so the keys reach the page. */
export function suspendHotkeys(on: boolean): void {
  suspended = on;
  if (on) globalShortcut.unregisterAll();
  else apply(getSettings());
}

export const disposeHotkeys = (): void => globalShortcut.unregisterAll();
