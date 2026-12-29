import { app } from 'electron';

export const is = {
  get dev(): boolean {
    return !app.isPackaged;
  }
};

/**
 * Electron's own, unmodified user agent. Read here because index.ts replaces
 * app.userAgentFallback right after importing this file.
 */
export const NATIVE_UA = app.userAgentFallback;

/**
 * A desktop Chrome UA matching the bundled Chromium, for talking to YouTube. Not for Google's
 * sign-in page: Google rejects a browser that says "Chrome" while its other signals say otherwise,
 * so the sign-in window uses NATIVE_UA.
 */
export const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${
  (process.versions.chrome ?? '142.0.0.0').split('.')[0]
}.0.0.0 Safari/537.36`;

// Dev-only: run against a separate profile folder (e.g. to see the signed-out screens without
// touching the real session). Imported first by index.ts, so this runs before anything reads userData.
if (!app.isPackaged && process.env.YTP_USERDATA) app.setPath('userData', process.env.YTP_USERDATA);
