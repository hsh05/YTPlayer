// Dev-only: drives the UI through a few screens and saves screenshots (YTP_SHOT=<dir>).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { log } from './logger';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function devShots(win: BrowserWindow, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code, true);
  const shot = async (name: string): Promise<void> => {
    const img = await win.webContents.capturePage();
    writeFileSync(join(dir, `${name}.png`), img.toPNG());
    log.info(`[devshot] ${name}`);
  };
  const steps: [string, string, number][] = [
    ['home', '', 9000],
    ['search', `__ytp.router.go({name:'search', q:'daft punk'})`, 6000],
    ['play', `document.querySelector('.search-songs .track-row')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`, 9000],
    ['queue', `document.querySelector('[aria-label="Up next"]')?.click()`, 3000],
    ['artist', `(()=>{const a=document.querySelector('.card-round');a&&a.click()})()`, 6000],
    ['album', `__ytp.router.go({name:'search', q:'random access memories'})`, 5000],
    ['album2', `document.querySelector('.card:not(.card-round)')?.click()`, 6000],
    ['now', `document.querySelector('[aria-label="Up next"]')?.click(); __ytp.router.go({name:'now'})`, 4000],
    ['nowLyrics', `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 3000],
    ['settings', `__ytp.router.go({name:'settings'})`, 3000]
  ];
  for (const [name, code, ms] of steps) {
    try {
      if (code) await js(code);
    } catch (e) {
      log.warn(`[devshot] step ${name} failed`, e);
    }
    await wait(ms);
    await shot(name);
    log.info(`[devshot] ${name} playing=`, await js(`__ytp.player.getSnapshot().isPlaying + ' ' + __ytp.player.audio.currentTime.toFixed(1)`));
  }
  const state = await js(`JSON.stringify({t:__ytp.player.getSnapshot().track?.title, playing:__ytp.player.getSnapshot().isPlaying, pos:__ytp.player.audio.currentTime, err:__ytp.player.getSnapshot().error})`);
  log.info('[devshot] state', state);
  console.log('DEVSHOT_DONE', state);
}
