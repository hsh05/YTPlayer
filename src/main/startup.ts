// "Start with Windows" via the registry Run key. Launched hidden (to the tray) when
// "Start minimized" is also on.
import { app } from 'electron';
import { getSettings, onSettings } from './store';
import { log } from './logger';

export function applyLoginItem(): void {
  const apply = (): void => {
    if (!app.isPackaged) return; // a dev build would register electron.exe
    const s = getSettings();
    app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ['--hidden'] });
    log.info(`[startup] start with Windows: ${s.startWithWindows}`);
  };
  apply();
  onSettings((s, prev) => {
    if (s.startWithWindows !== prev.startWithWindows) apply();
  });
}
