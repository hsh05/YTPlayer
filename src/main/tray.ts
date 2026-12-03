import { app, Menu, Tray, nativeImage } from 'electron';
import type { PlayerState } from '@shared/types';
import { hub } from './player-hub';
import { resourcesPath } from './paths';
import { mainWindow, showMain, toggleMain, setQuitting } from './windows';
import { toggleMini } from './mini';

let tray: Tray | null = null;
let lastKey = '';

export function initTray(): void {
  const icon = nativeImage.createFromPath(resourcesPath('tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createFromPath(resourcesPath('icon.png')) : icon);
  tray.on('click', () => toggleMain());
  tray.on('double-click', () => showMain());
  update(hub.state);
  hub.on('state', (s: PlayerState) => update(s));
}

function update(s: PlayerState): void {
  if (!tray || tray.isDestroyed()) return;
  const key = `${s.track?.videoId}|${s.isPlaying}|${s.likeStatus}|${!!mainWindow()?.isVisible()}`;
  if (key === lastKey) return;
  lastKey = key;
  const t = s.track;
  const artists = t?.artists.map((a) => a.name).join(', ') ?? '';
  // Windows limits tray tooltips to 127 characters.
  tray.setToolTip((t ? `${t.title} — ${artists}` : 'YTPlayer').slice(0, 127));
  const label = t ? (`${t.title} — ${artists}`.length > 60 ? `${`${t.title} — ${artists}`.slice(0, 57)}…` : `${t.title} — ${artists}`) : 'Nothing playing';
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label, enabled: false },
      { type: 'separator' },
      { label: s.isPlaying ? 'Pause' : 'Play', enabled: !!t, click: () => hub.command({ type: 'toggle' }) },
      { label: 'Next', enabled: !!t, click: () => hub.command({ type: 'next' }) },
      { label: 'Previous', enabled: !!t, click: () => hub.command({ type: 'prev' }) },
      { label: s.likeStatus === 'LIKE' ? 'Remove like' : 'Like', enabled: !!t, click: () => hub.command({ type: 'like' }) },
      { type: 'separator' },
      { label: mainWindow()?.isVisible() ? 'Hide YTPlayer' : 'Show YTPlayer', click: () => toggleMain() },
      { label: 'Mini player', click: () => toggleMini() },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          setQuitting();
          app.quit();
        }
      }
    ])
  );
}

/** Re-render the menu (e.g. after the main window is shown/hidden). */
export const refreshTray = (): void => {
  lastKey = '';
  update(hub.state);
};

export const disposeTray = (): void => tray?.destroy();
