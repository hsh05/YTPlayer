// Auto-update from GitHub Releases: check on launch and every 6 h, download in the background,
// then offer "Restart to update". Disabled in development builds.
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateStatus } from '@shared/types';
import { getSettings } from './store';
import { log } from './logger';

const { autoUpdater } = electronUpdater;
let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'dev' };
let notify: (s: UpdateStatus) => void = () => {};

function set(s: UpdateStatus): void {
  status = s;
  notify(s);
}

/** Release notes may be HTML or a list of per-version notes; reduce them to plain text. */
function notesText(n: unknown): string | undefined {
  const raw = Array.isArray(n) ? n.map((x: { version?: string; note?: string }) => `${x.version ?? ''}\n${x.note ?? ''}`).join('\n\n') : typeof n === 'string' ? n : undefined;
  return raw
    ?.replace(/<br\s*\/?>|<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 8000);
}

export function initUpdater(onStatus: (s: UpdateStatus) => void): void {
  notify = onStatus;
  if (!app.isPackaged) return;
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => set({ state: 'checking' }));
  autoUpdater.on('update-not-available', () => set({ state: 'none' }));
  autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version, progress: 0, notes: notesText(i.releaseNotes) }));
  autoUpdater.on('download-progress', (p) => set({ ...status, state: 'downloading', progress: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, notes: notesText(i.releaseNotes) ?? status.notes }));
  autoUpdater.on('error', (e) => {
    log.warn('[updater]', e?.message);
    if (status.state !== 'ready') set({ state: 'error', error: e?.message?.split('\n')[0] });
  });
  const auto = (): void => {
    if (getSettings().updates.autoCheck && status.state !== 'ready' && status.state !== 'downloading') void check();
  };
  setTimeout(auto, 15_000);
  setInterval(auto, 6 * 3600_000).unref();
}

export async function check(): Promise<UpdateStatus> {
  if (!app.isPackaged) return status;
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    set({ state: 'error', error: (e as Error).message.split('\n')[0] });
  }
  return status;
}

export const updateStatus = (): UpdateStatus => status;

export function installUpdate(): void {
  if (status.state === 'ready') autoUpdater.quitAndInstall(false, true);
}
