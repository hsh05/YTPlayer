// Discord Rich Presence over Discord's local IPC pipe. Only public track metadata is sent.
import { Client } from '@xhayper/discord-rpc';
import type { PlayerState } from '@shared/types';
import { hub } from './player-hub';
import { getSettings, onSettings } from './store';
import { log } from './logger';

const CLIENT_ID = '1578110723655991490';
const LISTENING = 2;

let client: Client | null = null;
let connected = false;
let connecting = false;
let retry: NodeJS.Timeout | undefined;
let pending: NodeJS.Timeout | undefined;
let lastKey = '';
let busy = false;
let dirty = false;
const sent: number[] = []; // times of recent updates, for Discord's 5-per-20-s limit
const LIMIT = 5;
const WINDOW = 20_000;

const enabled = (): boolean => getSettings().discord.enabled;

async function connect(): Promise<void> {
  if (connected || connecting || !enabled()) return;
  connecting = true;
  try {
    client?.removeAllListeners();
    client = new Client({ clientId: CLIENT_ID, transport: { type: 'ipc' } });
    client.on('ready', () => {
      connected = true;
      lastKey = '';
      log.info('[discord] connected');
      schedule(0);
    });
    client.on('disconnected', () => {
      connected = false;
      log.info('[discord] disconnected');
      scheduleReconnect();
    });
    client.on('error', (e: unknown) => log.warn('[discord] error', String(e)));
    await client.login();
  } catch {
    // Discord isn't running (or isn't installed). Try again later, quietly.
    connected = false;
    scheduleReconnect();
  } finally {
    connecting = false;
  }
}

function scheduleReconnect(): void {
  clearTimeout(retry);
  if (enabled()) retry = setTimeout(() => void connect(), 15_000);
}

async function disconnect(): Promise<void> {
  clearTimeout(retry);
  const c = client;
  client = null;
  connected = false;
  try {
    await c?.user?.clearActivity();
    await c?.destroy();
  } catch {
    /* ignore */
  }
}

function schedule(ms = 250): void {
  clearTimeout(pending);
  pending = setTimeout(() => void run(), ms);
}

/** Pushes the latest state, one update at a time. Updates past Discord's rate limit are dropped by
 *  Discord without an error, which left the old song showing; so wait for room, then send the newest. */
async function run(): Promise<void> {
  if (busy) {
    dirty = true;
    return;
  }
  const now = Date.now();
  while (sent.length && now - sent[0] > WINDOW) sent.shift();
  if (sent.length >= LIMIT) {
    schedule(sent[0] + WINDOW - now + 50);
    return;
  }
  busy = true;
  try {
    await push(hub.state);
  } finally {
    busy = false;
  }
  if (dirty) {
    dirty = false;
    schedule(0);
  }
}

async function push(s: PlayerState): Promise<void> {
  if (!connected || !client?.user) return;
  const cfg = getSettings().discord;
  const t = s.track;
  try {
    if (!t || (!s.isPlaying && cfg.hideWhenPaused)) {
      if (lastKey !== 'clear') {
        lastKey = 'clear';
        sent.push(Date.now());
        await client.user.clearActivity();
      }
      return;
    }
    const pos = hub.position();
    const start = Date.now() - pos * 1000;
    // Only re-send when something visible changes (Discord rate-limits to ~5 updates / 20 s).
    const key = `${t.videoId}|${s.isPlaying}|${Math.round(start / 2000)}|${cfg.showButton}`;
    if (key === lastKey) return;
    lastKey = key;
    sent.push(Date.now());
    const artists = t.artists.map((a) => a.name).join(', ');
    await client.user.setActivity({
      type: LISTENING,
      statusDisplayType: 1,
      details: clip(t.title),
      state: clip(s.isPlaying ? artists : `Paused · ${artists}`),
      largeImageKey: t.thumbnail && /^https:\/\//.test(t.thumbnail) ? t.thumbnail : undefined,
      largeImageText: t.album?.name ? clip(t.album.name) : undefined,
      ...(s.isPlaying && s.duration > 0 ? { startTimestamp: Math.round(start), endTimestamp: Math.round(start + s.duration * 1000) } : {}),
      buttons: cfg.showButton ? [{ label: 'Listen on YouTube Music', url: `https://music.youtube.com/watch?v=${t.videoId}` }] : undefined
    });
  } catch (e) {
    log.warn('[discord] update failed', String(e));
    // Forget what was sent so the retry isn't skipped as "unchanged".
    lastKey = '';
    if (connected) schedule(5_000);
  }
}

// Discord requires 2–128 characters.
const clip = (s: string): string => (s.length < 2 ? `${s}  ` : s.length > 128 ? `${s.slice(0, 125)}…` : s);

export function initDiscord(): void {
  hub.on('state', (next: PlayerState, prev: PlayerState) => {
    const jumped = Math.abs(next.position - (prev.position + (next.at - prev.at) / 1000)) > 2;
    const trackChanged = next.track?.videoId !== prev.track?.videoId;
    if (!trackChanged && next.isPlaying === prev.isPlaying && !jumped) return;
    // The player pauses for a moment while each song loads: wait that out instead of clearing the
    // status and spending two of Discord's few updates per skip.
    schedule(!next.isPlaying ? 1500 : trackChanged ? 100 : 300);
  });
  onSettings((s, prev) => {
    if (s.discord.enabled && !prev.discord.enabled) void connect();
    else if (!s.discord.enabled && prev.discord.enabled) void disconnect();
    else if (JSON.stringify(s.discord) !== JSON.stringify(prev.discord)) {
      lastKey = '';
      schedule(0);
    }
  });
  void connect();
}

export const disposeDiscord = disconnect;
