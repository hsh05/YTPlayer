import { useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react';
import { player, type PlayerSnapshot } from '../player/PlayerService';
import type { Settings } from '@shared/types';

export const usePlayer = (): PlayerSnapshot => useSyncExternalStore(player.subscribe, player.getSnapshot);

// ---------- playback clock ----------
// One shared timer for every progress bar, ring and lyrics view. It ticks only while music is
// playing and the window can be seen: 10 times a second when focused, once a second when another
// app (a game) has focus, and not at all when hidden. A per-frame loop here used to repaint the
// blurred player bar at the monitor's refresh rate, which cost games a lot of frames.
const FOCUSED_MS = 100;
const BACKGROUND_MS = 1000;
const posListeners = new Set<() => void>();
let pos = 0;
let clock: ReturnType<typeof setTimeout> | undefined;

const readPos = (): number => {
  const s = player.getSnapshot();
  return s.loading || !player.audio.src ? s.position : player.audio.currentTime;
};
const sample = (): void => {
  const p = readPos();
  if (p === pos) return;
  pos = p;
  posListeners.forEach((l) => l());
};
function schedule(): void {
  clearTimeout(clock);
  clock = undefined;
  sample();
  if (!posListeners.size || document.hidden || !player.getSnapshot().isPlaying) return;
  clock = setTimeout(schedule, document.hasFocus() ? FOCUSED_MS : BACKGROUND_MS);
}
// Re-evaluate on anything that changes whether (or how fast) the clock should run.
player.subscribe(schedule);
document.addEventListener('visibilitychange', schedule);
addEventListener('focus', schedule);
addEventListener('blur', schedule);

const subscribePos = (l: () => void): (() => void) => {
  posListeners.add(l);
  if (posListeners.size === 1) schedule();
  return () => void posListeners.delete(l);
};
const getPos = (): number => pos;
export const usePosition = (): number => useSyncExternalStore(subscribePos, getPos);

// Pause purely decorative looping animations (spinning art, equalizer, marquee) while the window
// is unfocused, so they don't keep the GPU busy behind a game.
const markIdle = (): void => void document.documentElement.classList.toggle('idle', document.hidden || !document.hasFocus());
markIdle();
document.addEventListener('visibilitychange', markIdle);
addEventListener('focus', markIdle);
addEventListener('blur', markIdle);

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
