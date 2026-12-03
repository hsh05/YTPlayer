// Applies the selected theme as CSS variables (+ optional theme CSS) on :root.
// Dynamic themes take --accent from the current album art. Settings can preview a theme live.
import { useSyncExternalStore } from 'react';
import type { ThemeInfo } from '@shared/types';
import { player } from '../player/PlayerService';

let themes: ThemeInfo[] = [];
let selected = 'dynamic';
let previewId: string | null = null;
let art: { accent: string; dark: string } | null = null;
let artFor = '';
const el = document.createElement('style');
el.id = 'ytp-theme';
document.head.appendChild(el);

const listeners = new Set<() => void>();
export const useThemes = (): ThemeInfo[] => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => themes);

function apply(): void {
  const t = themes.find((x) => x.id === (previewId ?? selected)) ?? themes.find((x) => x.id === 'dynamic');
  if (!t) return;
  const vars: Record<string, string> = { ...t.variables };
  if (t.dynamic && art) {
    vars['--accent'] = art.accent;
    vars['--accent-2'] = `color-mix(in oklab, ${art.accent} 55%, #3ee0d0)`;
    vars['--backdrop-gradient'] = `radial-gradient(1200px 800px at 15% 10%, color-mix(in srgb, ${art.accent} 18%, transparent), transparent 60%)`;
  }
  const decl = Object.entries(vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join('\n  ');
  el.textContent = `:root {\n  ${decl}\n}\n${t.cssText ?? ''}`;
  document.documentElement.dataset.theme = t.id;
  // Match the native caption buttons to the theme's text colour.
  requestAnimationFrame(() => {
    const text = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
    const hex = toHex(text);
    if (hex) window.ytp.app.setTitleBar({ color: '#00000000', symbolColor: hex });
  });
}

function toHex(c: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${[...c.slice(1)].map((x) => x + x).join('')}`;
  const m = c.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : null;
}

async function updateArt(): Promise<void> {
  const url = player.getSnapshot().track?.thumbnail;
  if (!url || url === artFor) return;
  artFor = url;
  const isDynamic = themes.find((x) => x.id === (previewId ?? selected))?.dynamic;
  if (!isDynamic) return;
  try {
    const c = await window.ytp.themes.artColor(url);
    if (artFor !== url) return;
    art = c;
    apply();
  } catch {
    /* keep previous accent */
  }
}

export function previewTheme(id: string | null): void {
  previewId = id;
  artFor = '';
  apply();
  void updateArt();
}

export function initTheme(): void {
  const setThemes = (t: ThemeInfo[]): void => {
    themes = t;
    listeners.forEach((l) => l());
    apply();
  };
  void window.ytp.themes.list().then(setThemes);
  window.ytp.themes.onChanged(setThemes);
  const onSettings = (s: { theme: string }): void => {
    if (s.theme === selected) return;
    selected = s.theme;
    artFor = '';
    apply();
    void updateArt();
  };
  void window.ytp.settings.get().then(onSettings);
  window.ytp.settings.onChanged(onSettings);
  player.subscribe(() => void updateArt());
}
