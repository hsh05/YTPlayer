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

  registerCoreIpc();
  hub.setEngine(mainWindow);
  const win = createMainWindow();
  warmUpPoToken();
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
  app.on('will-quit', () => disposePoToken());
  log.info(`YTPlayer ${app.getVersion()} started`);
}
