import type { Track } from '@shared/types';

export function fmtTime(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export const artistNames = (t: Track): string => t.artists.map((a) => a.name).join(', ');

export function totalDuration(tracks: Track[]): string {
  const s = tracks.reduce((a, t) => a + (t.durationSec ?? 0), 0);
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} hr ${m} min` : `${m} min`;
}

/** Ask Google's image CDN for a sharper/smaller variant when the URL supports it. */
export function sized(url: string | undefined, px: number): string | undefined {
  if (!url) return url;
  // Drop whatever size/crop options the URL came with (=s1200, =w544-h544-l90-rj, =w120-c-h120-k-c0x00ffffff-no-...).
  if (/googleusercontent|ggpht/.test(url)) return url.replace(/=[^/]*$/, '') + `=w${px}-h${px}-l90-rj`;
  return url;
}
