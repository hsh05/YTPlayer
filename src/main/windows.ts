import { app, BrowserWindow, screen, shell } from 'electron';
import { getSettings, updateSettings } from './store';
import { preloadPath, rendererUrl, resourcesPath } from './paths';
import { log } from './logger';

let main: BrowserWindow | null = null;
let quitting = false;

export const mainWindow = (): BrowserWindow | null => (main && !main.isDestroyed() ? main : null);
export const setQuitting = (): void => void (quitting = true);
export const isQuitting = (): boolean => quitting;

function visibleOnSomeDisplay(b: { x?: number; y?: number; width: number; height: number }): boolean {
  if (b.x === undefined || b.y === undefined) return false;
  return screen.getAllDisplays().some(({ workArea: w }) => b.x! + 80 > w.x && b.x! < w.x + w.width - 80 && b.y! >= w.y - 10 && b.y! < w.y + w.height - 80);
}

/** Blocks navigation away from the app and opens http(s) links in the system browser. */
export function hardenContents(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const allowed = process.env['ELECTRON_RENDERER_URL'] ?? 'file://';
    if (!url.startsWith(allowed)) e.preventDefault();
  });
}

export function createMainWindow(): BrowserWindow {
  const s = getSettings();
  const bounds = { ...s.window };
  if (!visibleOnSomeDisplay(bounds)) {
    delete bounds.x;
    delete bounds.y;
  }
  main = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'YTPlayer',
    backgroundColor: '#07070b',
    icon: resourcesPath('icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#e8e8f0', height: 40 },
    webPreferences: {
      preload: preloadPath('index'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Leave Chromium's throttling on: when the window is hidden, minimized or covered (by a
      // full-screen game, say) it stops drawing frames. Audio keeps playing regardless.
      spellcheck: false
    }
  });
  hardenContents(main);
  if (s.window.maximized) main.maximize();

  const saveBounds = (): void => {
    if (!main || main.isDestroyed() || main.isMinimized() || main.isFullScreen()) return;
    const maximized = main.isMaximized();
    const b = maximized ? main.getNormalBounds() : main.getBounds();
    updateSettings({ window: { width: b.width, height: b.height, x: b.x, y: b.y, maximized } });
  };
  let t: NodeJS.Timeout | undefined;
  const debounced = (): void => {
    clearTimeout(t);
    t = setTimeout(saveBounds, 400);
  };
  main.on('resize', debounced);
  main.on('move', debounced);
  main.on('maximize', saveBounds);
  main.on('unmaximize', saveBounds);

  main.on('close', (e) => {
    saveBounds();
    if (!quitting && getSettings().closeToTray) {
      e.preventDefault();
      main?.hide();
    }
  });
  main.on('closed', () => (main = null));
  main.on('enter-full-screen', () => main?.webContents.send('app:fullScreen', true));
  main.on('leave-full-screen', () => main?.webContents.send('app:fullScreen', false));
  // Hiding to the tray while in full screen would bring it back full screen with no way out but Esc.
  main.on('hide', () => main?.isFullScreen() && main.setFullScreen(false));

  main.webContents.on('did-finish-load', () => main?.webContents.setZoomFactor(getSettings().zoom));
  main.once('ready-to-show', () => {
    const hidden = process.argv.includes('--hidden') && getSettings().startMinimized;
    if (!hidden) main?.show();
  });
  // Ctrl+Q quits for real (closing the window only hides it to the tray).
  main.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'q') {
      e.preventDefault();
      quitting = true;
      app.quit();
    }
  });
  main.webContents.on('render-process-gone', (_e, d) => log.error('[window] renderer gone', d));

  const target = rendererUrl('index');
  if (target.url) void main.loadURL(target.url);
  else void main.loadFile(target.file!);
  return main;
}

export function showMain(): void {
  const w = mainWindow() ?? createMainWindow();
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
}

export function toggleMain(): void {
  const w = mainWindow();
  if (w?.isVisible() && w.isFocused()) w.hide();
  else showMain();
}

app.on('before-quit', () => (quitting = true));
