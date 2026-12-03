import { useEffect, useState } from 'react';
import type { Lyrics, Track } from '@shared/types';

type Entry = { state: 'loading' } | { state: 'done'; lyrics: Lyrics | null } | { state: 'error'; error: string };
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

function load(t: Track, duration: number, force = false): void {
  if (!force && cache.has(t.videoId)) return;
  cache.set(t.videoId, { state: 'loading' });
  emit();
  window.ytp.lyrics.get(t, duration).then(
    (lyrics) => {
      cache.set(t.videoId, { state: 'done', lyrics });
      emit();
    },
    (e: Error) => {
      cache.set(t.videoId, { state: 'error', error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
      emit();
    }
  );
}

/** Lyrics for a track; shared between the side panel and the big lyrics view (fetched once). */
export function useLyrics(t: Track | null, duration: number): Entry & { retry: () => void } {
  const [, force] = useState(0);
  const d = duration || t?.durationSec || 0;
  useEffect(() => {
    const l = (): void => force((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  useEffect(() => {
    // Wait for a duration so LRCLIB matching can use it (falls back after 2 s).
    if (!t) return;
    if (d > 0) return load(t, d);
    const id = setTimeout(() => load(t, 0), 2000);
    return () => clearTimeout(id);
  }, [t?.videoId, d > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = (t && cache.get(t.videoId)) || { state: 'loading' as const };
  return { ...e, retry: () => t && load(t, d, true) };
}
