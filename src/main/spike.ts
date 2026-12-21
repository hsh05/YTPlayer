// Phase 0 self-test (dev only): `npm run spike`. Verifies stream resolution, PO tokens,
// full-file range access (seeking) and real <audio> playback in Chromium.
import { app, BrowserWindow } from 'electron';
import { log } from './logger';
import * as ytm from './ytm';

const results: Record<string, string> = {};
const pass = (k: string, v: string): void => void (results[k] = `PASS ${v}`);
const fail = (k: string, v: string): void => void (results[k] = `FAIL ${v}`);

export async function runSpike(): Promise<void> {
  // Hidden windows (session refresh, audio test) come and go; don't quit when the last one closes.
  app.on('window-all-closed', () => undefined);
  try {
    const s = await ytm.search('Daft Punk Get Lucky');
    const song = s.songs[0]?.track;
    if (!song) throw new Error('no search result');
    pass('search', `${song.videoId} ${song.title}`);

    const t0 = Date.now();
    const stream = await ytm.resolveStream(song.videoId);
    pass('resolve', `${stream.mimeType} ${stream.bitrate}bps in ${Date.now() - t0}ms, pot=${stream.url.includes('pot=')}`);

    const head = await fetch(stream.url, { method: 'HEAD' });
    const len = Number(head.headers.get('content-length') ?? 0);
    const codes: number[] = [];
    for (const f of [0, 0.25, 0.5, 0.9]) {
      const off = Math.floor(len * f);
      codes.push((await fetch(stream.url, { headers: { Range: `bytes=${off}-${off + 4095}` } })).status);
    }
    (codes.every((c) => c === 206) ? pass : fail)('ranges', `len=${len} codes=${codes.join(',')}`);

    // Real playback in Chromium's media stack.
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    win.webContents.setAudioMuted(true);
    await win.loadURL('data:text/html,<audio id=a></audio>');
    const play = await win.webContents.executeJavaScript(`
      new Promise(async (resolve) => {
        const a = document.getElementById('a'); const out = {};
        const wait = (ev, ms) => new Promise(r => { const t = setTimeout(() => r('timeout'), ms); a.addEventListener(ev, () => { clearTimeout(t); r('ok'); }, { once: true }); });
        a.src = ${JSON.stringify(stream.url)};
        try { await a.play(); } catch (e) { resolve({ error: String(e) }); return; }
        await new Promise(r => setTimeout(r, 2500)); out.t1 = a.currentTime;
        a.currentTime = a.duration * 0.5; out.seekMid = await wait('seeked', 15000);
        await new Promise(r => setTimeout(r, 2500)); out.t2 = a.currentTime; out.duration = a.duration;
        a.currentTime = a.duration - 3; out.ended = await wait('ended', 20000);
        out.err = a.error && a.error.message; resolve(out);
      })`);
    win.destroy();
    const ok = play.t1 > 1 && play.seekMid === 'ok' && play.t2 > play.duration * 0.5 && play.ended === 'ok';
    (ok ? pass : fail)('audio', JSON.stringify(play));

    const lyr = await ytm.lyricsFromYouTube(song.videoId);
    pass('ytLyrics', lyr ? `${lyr.length} chars` : 'none');

    try {
      const home = await ytm.home();
      const auth = await ytm.authState();
      pass('home', `${home.shelves.length} shelves; auth=${JSON.stringify({ signedIn: auth.signedIn, expired: !!auth.expired, account: auth.account?.name ? 'yes' : 'no' })}`);
    } catch (e) {
      fail('home', String((e as Error).message ?? e));
    }

    try {
      const lib = await ytm.library();
      pass('library', `${lib.playlists.length} playlists: ${lib.playlists.slice(0, 5).map((p) => p.title).join(' | ')}`);
    } catch (e) {
      fail('library', String((e as Error).message ?? e));
    }

    // URL longevity: same URL must still serve data after 10+ minutes (only when asked; slow).
    if (process.env.YTP_SPIKE_LONG) {
      await new Promise((r) => setTimeout(r, 11 * 60_000));
      const off = Math.floor(len * 0.7);
      const late = await fetch(stream.url, { headers: { Range: `bytes=${off}-${off + 4095}` } });
      (late.status === 206 ? pass : fail)('after11min', String(late.status));
    }
  } catch (e) {
    fail('fatal', String((e as Error).stack ?? e));
  }
  log.info('[spike] RESULTS ' + JSON.stringify(results, null, 2));
  console.log('SPIKE_RESULTS ' + JSON.stringify(results, null, 2));
  app.exit(Object.values(results).some((v) => v.startsWith('FAIL')) ? 1 : 0);
}
