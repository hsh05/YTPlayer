// Lyrics: LRCLIB (synced) → LRCLIB search (duration within ±2 s) → YouTube Music (unsynced).
// Only track title/artist/album/duration are sent to LRCLIB; never cookies or account data.
import { app, net } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import type { Lyrics, LyricLine, Track } from '@shared/types';
import { lyricsFromYouTube } from './ytm';
import { log } from './logger';

const UA = `YTPlayer/${app.getVersion()} (https://github.com/hsh05/YTPlayer)`;
const cacheDir = (): string => join(app.getPath('userData'), 'lyrics-cache');
const MISS_TTL = 3 * 24 * 3600_000;

interface LrclibRecord {
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  let offset = 0;
  for (const raw of lrc.split(/\r?\n/)) {
    const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (off) offset = Number(off[1]) / 1000;
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ time: Math.max(0, Number(m[1]) * 60 + Number(m[2].replace(':', '.')) - offset), text });
  }
  return out.sort((a, b) => a.time! - b.time!);
}

const plainLines = (text: string): LyricLine[] => text.split(/\r?\n/).map((t) => ({ text: t.trim() }));

/** "Song (feat. X) - Remastered 2011" → "Song" for fuzzy search. */
const cleanTitle = (s: string): string =>
  s
    .replace(/\s*[([](feat|ft|with|prod)\.?[^)\]]*[)\]]/gi, '')
    .replace(/\s*[([][^)\]]*(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|version|edit|live)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live).*$/i, '')
    .trim();

async function lrclib(path: string, params: Record<string, string>): Promise<unknown> {
  const url = `https://lrclib.net/api/${path}?${new URLSearchParams(params)}`;
  const res = await net.fetch(url, { headers: { 'User-Agent': UA, 'Lrclib-Client': UA } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}

function toLyrics(r: LrclibRecord): Lyrics | null {
  if (r.syncedLyrics?.trim()) {
    const lines = parseLrc(r.syncedLyrics);
    if (lines.length) return { source: 'lrclib', synced: true, lines };
  }
  if (r.plainLyrics?.trim()) return { source: 'lrclib', synced: false, lines: plainLines(r.plainLyrics) };
  return null;
}

async function fromLrclib(t: Track, duration: number): Promise<Lyrics | null> {
  const artist = t.artists[0]?.name ?? '';
  const title = t.title;
  const d = Math.round(duration);
  // 1) exact signature match
  if (artist && d > 0) {
    const params: Record<string, string> = { artist_name: artist, track_name: title, duration: String(d) };
    if (t.album?.name) params.album_name = t.album.name;
    const exact = (await lrclib('get', params)) as LrclibRecord | null;
    if (exact && !exact.instrumental) {
      const l = toLyrics(exact);
      if (l) return l;
    }
  }
  // 2) search, keeping only results within ±2 s of the real duration; prefer synced
  const tries: Record<string, string>[] = [{ track_name: cleanTitle(title), artist_name: artist }, { q: `${cleanTitle(title)} ${artist}`.trim() }];
  for (const p of tries) {
    const list = ((await lrclib('search', p)) as LrclibRecord[] | null) ?? [];
    const ok = list.filter((r) => !r.instrumental && (d <= 0 || Math.abs(r.duration - duration) <= 2));
    const pick = ok.find((r) => r.syncedLyrics) ?? ok.find((r) => r.plainLyrics);
    if (pick) return toLyrics(pick);
  }
  return null;
}

export async function getLyrics(t: Track, duration: number): Promise<Lyrics | null> {
  const file = join(cacheDir(), `${t.videoId}.json`);
  try {
    const c = JSON.parse(await fs.readFile(file, 'utf8')) as { at: number; lyrics: Lyrics | null };
    // Cached hits are kept; misses are retried after a few days (LRCLIB grows constantly).
    if (c.lyrics || Date.now() - c.at < MISS_TTL) return c.lyrics;
  } catch {
    /* not cached */
  }
  let lyrics: Lyrics | null = null;
  let failed = false;
  try {
    lyrics = await fromLrclib(t, duration);
  } catch (e) {
    failed = true;
    log.warn('[lyrics] LRCLIB failed', String(e));
  }
  if (!lyrics) {
    const yt = await lyricsFromYouTube(t.videoId);
    if (yt) lyrics = { source: 'youtube', synced: false, lines: plainLines(yt) };
  }
  // Don't cache a miss caused by a network failure.
  if (lyrics || !failed) {
    await fs.mkdir(cacheDir(), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ at: Date.now(), lyrics })).catch(() => undefined);
  }
  return lyrics;
}
