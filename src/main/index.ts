import { app } from 'electron';
import { CHROME_UA } from './env';
import { log } from './logger';

app.userAgentFallback = CHROME_UA;
app.setAppUserModelId('com.hsh05.ytplayer');

// One instance only; a second launch focuses the first.
if (!process.env.YTP_SPIKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void start();
}

async function start(): Promise<void> {
  await app.whenReady();
  if (process.env.YTP_SPIKE) {
    const { runSpike } = await import('./spike');
    await runSpike();
    return;
  }
  const { createMainWindow, showMain, mainWindow } = await import('./windows');
  const { registerCoreIpc } = await import('./ipc');
  const { hub } = await import('./player-hub');
  const { warmUpPoToken, disposePoToken } = await import('./potoken');
  const { refreshSession, getCookie } = await import('./auth');

  const { broadcast } = await import('./ipc');
  const { initDiscord, disposeDiscord } = await import('./discord');
  const { initTray, disposeTray, refreshTray } = await import('./tray');
  const { initHotkeys, disposeHotkeys } = await import('./hotkeys');
  const { initScrobbling, flushScrobbles } = await import('./scrobble');
  const { initUpdater } = await import('./updater');
  const { watchThemes, stopWatchingThemes } = await import('./themes');
  const { applyLoginItem } = await import('./startup');

  registerCoreIpc();
  hub.setEngine(mainWindow);
  const win = createMainWindow();
  win.on('show', refreshTray);
  win.on('hide', refreshTray);
  warmUpPoToken();

  // Each integration is isolated: one failing must never take the app down.
  const safe = (name: string, fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      log.error(`[init] ${name} failed`, e);
    }
  };
  safe('tray', initTray);
  safe('hotkeys', initHotkeys);
  safe('discord', initDiscord);
  safe('scrobbling', () => initScrobbling((s) => broadcast('scrobble:status', s)));
  safe('updater', () => initUpdater((s) => broadcast('updates:status', s)));
  safe('themes', () => watchThemes((t) => broadcast('themes:changed', t)));
  safe('startup', applyLoginItem);
  if (!app.isPackaged && process.env.YTP_SHOT) {
    const dir = process.env.YTP_SHOT;
    win.webContents.once('did-finish-load', () => void import('./devshot').then((m) => m.devShots(win, dir)).finally(() => app.exit(0)));
  }

  // Keep the Google session fresh: once shortly after launch, then every 6 hours.
  const refresh = (): void => {
    if (getCookie()) void refreshSession().catch((e) => log.warn('[auth] refresh failed', e));
  };
  setTimeout(refresh, 60_000);
  setInterval(refresh, 6 * 3600_000);

  app.on('second-instance', () => showMain());
  app.on('activate', () => showMain());
  app.on('window-all-closed', () => {
    /* stays alive in the tray; quit happens through the tray or Ctrl+Q */
  });
  app.on('will-quit', () => {
    disposePoToken();
    disposeHotkeys();
    disposeTray();
    stopWatchingThemes();
    void disposeDiscord();
    void flushScrobbles();
  });
  log.info(`YTPlayer ${app.getVersion()} started`);
}
