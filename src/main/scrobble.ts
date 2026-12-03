// ListenBrainz (primary) and Last.fm (optional) scrobbling.
// - "playing now" when a track starts; a listen once it has actually been played for
//   min(50 %, 4 min), and only for tracks longer than 30 s.
// - Failed submissions go to an on-disk queue that is retried with backoff.
// - Tokens/secrets live in safeStorage (see store.secrets) and are never logged.
// Uses Node's fetch, which has no cookie jar: no Google cookies can leak to these services.
import { app, shell } from 'electron';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type { PlayerState, ScrobblerStatus, Track } from '@shared/types';
import { hub } from './player-hub';
import { getSettings, onSettings, secrets, updateSettings } from './store';
import { log } from './logger';

const LB = 'https://api.listenbrainz.org';
const LFM = 'https://ws.audioscrobbler.com/2.0/';
const K_LB = 'listenbrainz.token';
const K_LFM_KEY = 'lastfm.apiKey';
const K_LFM_SECRET = 'lastfm.secret';
const K_LFM_SESSION = 'lastfm.session';

type Service = 'listenbrainz' | 'lastfm';
interface Listen {
  service: Service;
  at: number; // unix seconds when the track started
  track: Pick<Track, 'videoId' | 'title' | 'artists' | 'album' | 'durationSec'>;
  duration: number;
  attempts: number;
}

/** A permanent rejection (bad data or auth) — retrying won't help. */
class Rejected extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

let status: ScrobblerStatus = {
  listenbrainz: { connected: false, enabled: true, queued: 0 },
  lastfm: { configured: false, connected: false, enabled: false, queued: 0 }
};
let onStatusCb: (s: ScrobblerStatus) => void = () => {};

// ---------- offline queue ----------
const queueFile = (): string => join(app.getPath('userData'), 'scrobble-queue.json');
let queue: Listen[] = [];
function loadQueue(): void {
  try {
    queue = JSON.parse(readFileSync(queueFile(), 'utf8'));
    if (!Array.isArray(queue)) queue = [];
  } catch {
    queue = [];
  }
}
function saveQueue(): void {
  try {
    mkdirSync(dirname(queueFile()), { recursive: true });
    writeFileSync(queueFile(), JSON.stringify(queue.slice(-5000)));
  } catch (e) {
    log.warn('[scrobble] could not save queue', String(e));
  }
}

// ---------- ListenBrainz ----------
let lbBlockedUntil = 0;

async function lbFetch(path: string, init: RequestInit = {}, token = secrets.get(K_LB)): Promise<unknown> {
  if (!token) throw new Rejected('No ListenBrainz token');
  const wait = lbBlockedUntil - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
  const res = await fetch(LB + path, {
    ...init,
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json', 'User-Agent': `YTPlayer/${app.getVersion()}` }
  });
  // Respect the rate limit headers: if we're out of requests, wait for the window to reset.
  const remaining = Number(res.headers.get('X-RateLimit-Remaining'));
  const resetIn = Number(res.headers.get('X-RateLimit-Reset-In'));
  if ((res.status === 429 || remaining === 0) && Number.isFinite(resetIn)) lbBlockedUntil = Date.now() + (resetIn + 1) * 1000;
  if (res.status === 429) throw new Error('rate limited');
  if (res.status >= 500) throw new Error(`ListenBrainz ${res.status}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Rejected((body as { error?: string }).error ?? `ListenBrainz ${res.status}`);
  return body;
}

function lbPayload(t: Listen['track'], duration: number, at?: number): unknown {
  return {
    ...(at ? { listened_at: at } : {}),
    track_metadata: {
      artist_name: t.artists.map((a) => a.name).join(', ') || 'Unknown artist',
      track_name: t.title,
      ...(t.album?.name ? { release_name: t.album.name } : {}),
      additional_info: {
        submission_client: 'YTPlayer',
        submission_client_version: app.getVersion(),
        music_service: 'music.youtube.com',
        music_service_name: 'YouTube Music',
        origin_url: `https://music.youtube.com/watch?v=${t.videoId}`,
        ...(duration > 0 ? { duration_ms: Math.round(duration * 1000) } : {}),
        artist_names: t.artists.map((a) => a.name)
      }
    }
  };
}

async function lbSubmit(type: 'playing_now' | 'single', t: Listen['track'], duration: number, at?: number): Promise<void> {
  await lbFetch('/1/submit-listens', { method: 'POST', body: JSON.stringify({ listen_type: type, payload: [lbPayload(t, duration, at)] }) });
}

export async function setListenBrainzToken(token: string): Promise<{ ok: boolean; username?: string; error?: string }> {
  token = token.trim();
  if (!/^[\w-]{8,100}$/.test(token)) return { ok: false, error: 'That does not look like a ListenBrainz token.' };
  try {
    const r = (await lbFetch('/1/validate-token', { method: 'GET' }, token)) as { valid?: boolean; user_name?: string; message?: string };
    if (!r.valid) return { ok: false, error: r.message ?? 'Invalid token' };
    secrets.set(K_LB, token);
    updateSettings({ listenbrainz: { enabled: true, username: r.user_name } });
    refreshStatus();
    void flush();
    return { ok: true, username: r.user_name };
  } catch (e) {
    return { ok: false, error: e instanceof Rejected ? 'Invalid token' : `Could not reach ListenBrainz (${(e as Error).message})` };
  }
}

export function clearListenBrainz(): void {
  secrets.set(K_LB, undefined);
  updateSettings((s) => ({ listenbrainz: { ...s.listenbrainz, username: undefined } }));
  queue = queue.filter((l) => l.service !== 'listenbrainz');
  saveQueue();
  refreshStatus();
}

// ---------- Last.fm ----------
function lfmSign(params: Record<string, string>, secret: string): string {
  const base = Object.keys(params)
    .filter((k) => k !== 'format' && k !== 'callback')
    .sort()
    .map((k) => k + params[k])
    .join('');
  return createHash('md5').update(base + secret, 'utf8').digest('hex');
}

async function lfmCall(method: string, params: Record<string, string>, opts: { post?: boolean; session?: boolean } = {}): Promise<Record<string, any>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const apiKey = secrets.get(K_LFM_KEY);
  const secret = secrets.get(K_LFM_SECRET);
  if (!apiKey || !secret) throw new Rejected('Last.fm is not configured');
  const p: Record<string, string> = { ...params, method, api_key: apiKey };
  if (opts.session) {
    const sk = secrets.get(K_LFM_SESSION);
    if (!sk) throw new Rejected('Last.fm is not connected');
    p.sk = sk;
  }
  p.api_sig = lfmSign(p, secret);
  p.format = 'json';
  const body = new URLSearchParams(p);
  const res = await fetch(opts.post ? LFM : `${LFM}?${body}`, {
    method: opts.post ? 'POST' : 'GET',
    headers: { 'User-Agent': `YTPlayer/${app.getVersion()}`, ...(opts.post ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: opts.post ? body : undefined
  });
  if (res.status >= 500) throw new Error(`Last.fm ${res.status}`);
  const json = (await res.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (json.error) {
    // 11/16 = temporary service problems, 29 = rate limit: retry later. Everything else is permanent.
    if ([11, 16, 29].includes(json.error)) throw new Error(json.message);
    if (json.error === 9) secrets.set(K_LFM_SESSION, undefined); // invalid session key
    throw new Rejected(json.message ?? `Last.fm error ${json.error}`, json.error);
  }
  return json;
}

export async function setLastfmCredentials(apiKey: string, secret: string): Promise<{ ok: boolean; error?: string }> {
  apiKey = apiKey.trim();
  secret = secret.trim();
  if (!/^[0-9a-f]{32}$/i.test(apiKey) || !/^[0-9a-f]{32}$/i.test(secret)) return { ok: false, error: 'API key and secret are 32-character hex strings.' };
  secrets.set(K_LFM_KEY, apiKey);
  secrets.set(K_LFM_SECRET, secret);
  secrets.set(K_LFM_SESSION, undefined);
  refreshStatus();
  return { ok: true };
}

let lfmConnecting = false;
/** Desktop auth: get a token, let the user approve it in the browser, then poll for the session. */
export async function connectLastfm(): Promise<{ ok: boolean; username?: string; error?: string }> {
  if (lfmConnecting) return { ok: false, error: 'Already waiting for Last.fm approval.' };
  lfmConnecting = true;
  try {
    const { token } = await lfmCall('auth.getToken', {});
    await shell.openExternal(`https://www.last.fm/api/auth/?api_key=${secrets.get(K_LFM_KEY)}&token=${token}`);
    const until = Date.now() + 3 * 60_000;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const { session } = await lfmCall('auth.getSession', { token });
        secrets.set(K_LFM_SESSION, session.key);
        updateSettings({ lastfm: { enabled: true, username: session.name } });
        refreshStatus();
        void flush();
        return { ok: true, username: session.name };
      } catch (e) {
        // 14 = not approved yet: keep polling. Network hiccups: keep polling. Anything else is final.
        if (e instanceof Rejected && e.code !== 14) return { ok: false, error: e.message };
      }
    }
    return { ok: false, error: 'Timed out waiting for approval on last.fm.' };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  } finally {
    lfmConnecting = false;
  }
}

export function clearLastfm(): void {
  for (const k of [K_LFM_KEY, K_LFM_SECRET, K_LFM_SESSION]) secrets.set(k, undefined);
  updateSettings((s) => ({ lastfm: { ...s.lastfm, enabled: false, username: undefined } }));
  queue = queue.filter((l) => l.service !== 'lastfm');
  saveQueue();
  refreshStatus();
}

const lfmBase = (t: Listen['track'], duration: number): Record<string, string> => ({
  artist: t.artists[0]?.name ?? 'Unknown artist',
  track: t.title,
  ...(t.album?.name ? { album: t.album.name } : {}),
  ...(duration > 0 ? { duration: String(Math.round(duration)) } : {})
});

// ---------- status ----------
const lbReady = (): boolean => !!secrets.get(K_LB) && getSettings().listenbrainz.enabled;
const lfmReady = (): boolean => !!secrets.get(K_LFM_SESSION) && getSettings().lastfm.enabled;

function refreshStatus(error?: Partial<Record<Service, string | undefined>>): void {
  const s = getSettings();
  status = {
    listenbrainz: {
      connected: !!secrets.get(K_LB),
      username: s.listenbrainz.username,
      enabled: s.listenbrainz.enabled,
      queued: queue.filter((l) => l.service === 'listenbrainz').length,
      error: error && 'listenbrainz' in error ? error.listenbrainz : status.listenbrainz.error
    },
    lastfm: {
      configured: !!secrets.get(K_LFM_KEY) && !!secrets.get(K_LFM_SECRET),
      connected: !!secrets.get(K_LFM_SESSION),
      username: s.lastfm.username,
      enabled: s.lastfm.enabled,
      queued: queue.filter((l) => l.service === 'lastfm').length,
      error: error && 'lastfm' in error ? error.lastfm : status.lastfm.error
    }
  };
  onStatusCb(status);
}
export const scrobbleStatus = (): ScrobblerStatus => status;

// ---------- submission ----------
async function send(l: Listen): Promise<void> {
  if (l.service === 'listenbrainz') await lbSubmit('single', l.track, l.duration, l.at);
  else await lfmCall('track.scrobble', { ...lfmBase(l.track, l.duration), timestamp: String(l.at) }, { post: true, session: true });
}

let flushing = false;
let backoff = 30_000;
let flushTimer: NodeJS.Timeout | undefined;

/** Sends queued listens in order; stops at the first network failure and retries later. */
async function flush(): Promise<void> {
  if (flushing || !queue.length) return;
  flushing = true;
  const errors: Partial<Record<Service, string | undefined>> = {};
  try {
    for (const l of [...queue]) {
      if ((l.service === 'listenbrainz' && !lbReady()) || (l.service === 'lastfm' && !lfmReady())) continue;
      try {
        await send(l);
        queue.splice(queue.indexOf(l), 1);
        errors[l.service] = undefined;
        backoff = 30_000;
      } catch (e) {
        l.attempts++;
        if (e instanceof Rejected || l.attempts > 50) {
          log.warn(`[scrobble] ${l.service} rejected "${l.track.title}": ${(e as Error).message}`);
          queue.splice(queue.indexOf(l), 1);
          errors[l.service] = (e as Error).message;
        } else {
          errors[l.service] = `Offline — will retry (${(e as Error).message})`;
          backoff = Math.min(backoff * 2, 30 * 60_000);
          break;
        }
      }
    }
  } finally {
    flushing = false;
    saveQueue();
    refreshStatus(errors);
    clearTimeout(flushTimer);
    if (queue.length) flushTimer = setTimeout(() => void flush(), backoff);
  }
}

function enqueue(t: Track, duration: number, at: number): void {
  const track = { videoId: t.videoId, title: t.title, artists: t.artists, album: t.album, durationSec: t.durationSec };
  if (lbReady()) queue.push({ service: 'listenbrainz', at, track, duration, attempts: 0 });
  if (lfmReady()) queue.push({ service: 'lastfm', at, track, duration, attempts: 0 });
  saveQueue();
  void flush();
}

async function nowPlaying(t: Track, duration: number): Promise<void> {
  // "Playing now" is ephemeral: never queued, failures are ignored.
  if (lbReady()) lbSubmit('playing_now', t, duration).catch((e) => log.debug('[scrobble] LB playing_now failed', (e as Error).message));
  if (lfmReady())
    lfmCall('track.updateNowPlaying', lfmBase(t, duration), { post: true, session: true }).catch((e) =>
      log.debug('[scrobble] Last.fm nowPlaying failed', (e as Error).message)
    );
}

// ---------- play tracking ----------
interface Session {
  track: Track;
  startedAt: number;
  played: number; // seconds actually played
  lastTick?: number; // ms timestamp while playing
  announced: boolean;
  scrobbled: boolean;
}
let cur: Session | null = null;

function tick(s: PlayerState): void {
  if (!cur) return;
  const now = Date.now();
  if (cur.lastTick !== undefined) cur.played += Math.min(5, (now - cur.lastTick) / 1000);
  cur.lastTick = s.isPlaying ? now : undefined;
  const duration = s.duration || cur.track.durationSec || 0;
  if (s.isPlaying && !cur.announced && duration > 0) {
    cur.announced = true;
    if (duration > 30) void nowPlaying(cur.track, duration);
  }
  if (!cur.scrobbled && duration > 30 && cur.played >= Math.min(duration / 2, 240)) {
    cur.scrobbled = true;
    enqueue(cur.track, duration, cur.startedAt);
  }
}

function onState(next: PlayerState, prev: PlayerState): void {
  const t = next.track;
  // New track, or the same track restarted after finishing (repeat one).
  const restarted = t && prev.track?.videoId === t.videoId && prev.duration > 0 && prev.position > prev.duration - 5 && next.position < 3;
  if (t?.videoId !== cur?.track.videoId || restarted) {
    if (cur) tick({ ...prev, isPlaying: false });
    cur = t ? { track: t, startedAt: Math.floor(Date.now() / 1000), played: 0, announced: false, scrobbled: false } : null;
  }
  tick(next);
}

export function initScrobbling(onStatus: (s: ScrobblerStatus) => void): void {
  onStatusCb = onStatus;
  loadQueue();
  refreshStatus();
  hub.on('state', onState);
  setInterval(() => tick({ ...hub.state }), 5000).unref();
  onSettings((s, prev) => {
    if (s.listenbrainz.enabled !== prev.listenbrainz.enabled || s.lastfm.enabled !== prev.lastfm.enabled) {
      refreshStatus();
      void flush();
    }
  });
  setTimeout(() => void flush(), 10_000);
}

export const flushScrobbles = flush;
