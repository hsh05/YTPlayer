// Minimal in-memory router with back/forward history (no URL navigation: the window never leaves index.html).
import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'search'; q: string }
  | { name: 'library' }
  | { name: 'playlist'; id: string }
  | { name: 'album'; id: string }
  | { name: 'artist'; id: string }
  | { name: 'now' }
  | { name: 'settings'; section?: string };

let stack: Route[] = [{ name: 'home' }];
let pos = 0;
const listeners = new Set<() => void>();
let snap = { route: stack[0], canBack: false, canForward: false };
const emit = (): void => {
  snap = { route: stack[pos], canBack: pos > 0, canForward: pos < stack.length - 1 };
  listeners.forEach((l) => l());
};
const same = (a: Route, b: Route): boolean => JSON.stringify(a) === JSON.stringify(b);

export const router = {
  go(r: Route): void {
    if (same(stack[pos], r)) return;
    // Consecutive searches replace each other instead of piling up.
    if (r.name === 'search' && stack[pos].name === 'search') stack[pos] = r;
    else {
      stack = [...stack.slice(0, pos + 1), r].slice(-50);
      pos = stack.length - 1;
    }
    emit();
  },
  back(): void {
    if (pos > 0) (pos--, emit());
  },
  forward(): void {
    if (pos < stack.length - 1) (pos++, emit());
  },
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  get: () => snap
};

export const useRoute = (): typeof snap => useSyncExternalStore(router.subscribe, router.get);

/** Parses routes sent from the main process (tray, deep links). */
export function parseRoute(s: string): Route | null {
  const [name, arg] = s.split(':');
  switch (name) {
    case 'home':
    case 'library':
    case 'now':
      return { name };
    case 'settings':
      return { name, section: arg };
    default:
      return null;
  }
}
