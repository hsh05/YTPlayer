import { app } from 'electron';

export const is = {
  get dev(): boolean {
    return !app.isPackaged;
  }
};

/**
 * A desktop Chrome UA matching the bundled Chromium. Google blocks sign-in from browsers
 * that advertise "Electron", so every session uses this instead of Electron's default.
 */
export const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${
  (process.versions.chrome ?? '142.0.0.0').split('.')[0]
}.0.0.0 Safari/537.36`;

// Dev-only: run against a separate profile folder (e.g. to see the signed-out screens without
// touching the real session). Imported first by index.ts, so this runs before anything reads userData.
if (!app.isPackaged && process.env.YTP_USERDATA) app.setPath('userData', process.env.YTP_USERDATA);
