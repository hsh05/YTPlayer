import { useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react';
import { player, type PlayerSnapshot } from '../player/PlayerService';
import type { Settings } from '@shared/types';

export const usePlayer = (): PlayerSnapshot => useSyncExternalStore(player.subscribe, player.getSnapshot);

/** Smooth playback position (rAF while playing) without re-rendering the whole tree. */
export function usePosition(): number {
  const [pos, setPos] = useState(player.audio.currentTime);
  useEffect(() => {
    let raf = 0;
    const tick = (): void => {
      const s = player.getSnapshot();
      setPos(s.loading || !player.audio.src ? s.position : player.audio.currentTime);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return pos;
}

export interface Async<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload: () => void;
}

export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList): Async<T> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [n, setN] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let alive = true;
    setState((s) => ({ data: s.data, loading: true }));
    fnRef
      .current()
      .then((data) => alive && setState({ data, loading: false }))
      .catch((e: Error) => alive && setState({ error: cleanError(e), loading: false }));
    return () => void (alive = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

export function cleanError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (m.includes('SESSION_EXPIRED')) return 'SESSION_EXPIRED';
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

let settingsCache: Settings | null = null;
const settingsListeners = new Set<() => void>();
window.ytp.settings.get().then((s) => {
  settingsCache = s;
  settingsListeners.forEach((l) => l());
});
window.ytp.settings.onChanged((s) => {
  settingsCache = s;
  settingsListeners.forEach((l) => l());
});
export const useSettings = (): Settings | null =>
  useSyncExternalStore(
    (l) => (settingsListeners.add(l), () => void settingsListeners.delete(l)),
    () => settingsCache
  );
