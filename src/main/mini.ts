import { BrowserWindow, screen } from 'electron';
import { getSettings, updateSettings } from './store';
import { preloadPath, rendererUrl } from './paths';
import { hardenContents } from './windows';

let mini: BrowserWindow | null = null;
const W = 380;
const H = 132;

export const miniWindow = (): BrowserWindow | null => (mini && !mini.isDestroyed() ? mini : null);

function placement(): { x?: number; y?: number } {
  const { x, y } = getSettings().mini;
  if (x === undefined || y === undefined) {
    const wa = screen.getPrimaryDisplay().workArea;
    return { x: wa.x + wa.width - W - 24, y: wa.y + wa.height - H - 24 };
  }
  const visible = screen.getAllDisplays().some(({ workArea: w }) => x + 40 > w.x && x < w.x + w.width - 40 && y >= w.y - 10 && y < w.y + w.height - 40);
  return visible ? { x, y } : {};
}

export function openMini(): BrowserWindow {
  if (miniWindow()) {
    mini!.show();
    return mini!;
  }
  mini = new BrowserWindow({
    width: W,
    height: H,
    ...placement(),
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'YTPlayer mini',
    backgroundColor: '#07070b',
    roundedCorners: true,
    webPreferences: { preload: preloadPath('index'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  mini.setAlwaysOnTop(true, 'floating');
  hardenContents(mini);
  let t: NodeJS.Timeout | undefined;
  mini.on('move', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const b = miniWindow()?.getBounds();
      if (b) updateSettings({ mini: { x: b.x, y: b.y } });
    }, 400);
  });
  mini.on('closed', () => (mini = null));
  mini.once('ready-to-show', () => mini?.showInactive());
  const target = rendererUrl('mini');
  if (target.url) void mini.loadURL(target.url);
  else void mini.loadFile(target.file!);
  return mini;
}

export function closeMini(): void {
  miniWindow()?.close();
}

export function toggleMini(): void {
  if (miniWindow()?.isVisible()) closeMini();
  else openMini();
}
