// Dev-only: drives the UI through a few screens and saves screenshots (YTP_SHOT=<dir>).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { log } from './logger';
import { miniWindow, openMini } from './mini';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function devShots(win: BrowserWindow, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code, true);
  const shot = async (name: string): Promise<void> => {
    const img = await win.webContents.capturePage();
    writeFileSync(join(dir, `${name}.png`), img.toPNG());
    log.info(`[devshot] ${name}`);
  };
  const phase2: [string, string, number][] = [
    ['home', '', 9000],
    ['search', `__ytp.router.go({name:'search', q:'daft punk get lucky'})`, 6000],
    ['play', `document.querySelector('.search-songs .track-row')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`, 12000],
    ['lyricsPanel', `document.querySelector('[aria-label="Lyrics"]')?.click()`, 5000],
    ['nowLyrics', `document.querySelector('[aria-label="Lyrics"]')?.click(); __ytp.router.go({name:'now'}); setTimeout(()=>document.querySelector('[aria-label="Lyrics mode"]')?.click(),500)`, 5000],
    ['settings', `__ytp.router.go({name:'settings'})`, 3000],
    ['settingsAppearance', `document.getElementById('appearance').scrollIntoView()`, 1500],
    ['settingsScrobble', `document.getElementById('scrobbling').scrollIntoView()`, 1500],
    ['settingsHotkeys', `document.getElementById('hotkeys').scrollIntoView()`, 1500],
    ['settingsUpdates', `document.getElementById('updates').scrollIntoView()`, 1500],
    ['themeLight', `window.ytp.settings.set({theme:'light'}); __ytp.router.go({name:'home'})`, 4000],
    ['themeAmoled', `window.ytp.settings.set({theme:'amoled'}); __ytp.router.go({name:'now'})`, 4000],
    ['zoom125', `window.ytp.settings.set({theme:'dynamic'}); window.ytp.app.zoom(1.25)`, 3000],
    ['zoomReset', `window.ytp.app.zoom('reset')`, 2000]
  ];
  const signin: [string, string, number][] = [
    ['signin', '', 4000],
    ['signinPaste', `[...document.querySelectorAll('.signin button')].find((b)=>b.textContent.includes('browser'))?.click()`, 1500],
    ['signinError', `(()=>{const t=document.querySelector('.signin-textarea');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'accept: */*\\ncookie: PREF=f6=40000000');t.dispatchEvent(new Event('input',{bubbles:true}));setTimeout(()=>document.querySelector('.signin-actions .btn.primary').click(),200)})()`, 2500]
  ];
  if (process.env.YTP_SHOT_STEPS === 'readme') {
    // README screenshots at a fixed size. Captures twice because the first capture of a hidden
    // window can show the previous frame. Toasts are hidden so a test profile's errors don't show.
    win.setContentSize(1440, 900);
    await wait(500);
    const still = async (name: string): Promise<void> => {
      // wait (up to 8 s) for every visible image to finish loading
      await js(`new Promise((r)=>{const t=Date.now();const f=()=>[...document.images].every((i)=>i.complete)||Date.now()-t>8000?r(0):setTimeout(f,200);f()})`);
      await win.webContents.capturePage();
      await wait(400);
      await shot(name);
    };
    await js(`document.head.insertAdjacentHTML('beforeend','<style>.toast,.toasts,.pb-error{display:none!important}</style>')`);
    const q = process.env.YTP_SHOT_Q ?? 'laufey clockwork';
    const steps: [string | null, string | (() => unknown), number][] = [
      [null, '', 6000],
      ['search', `__ytp.router.go({name:'search', q:${JSON.stringify(q)}})`, 7000],
      [null, `document.querySelector('.search-songs .track-row')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`, 6000],
      ['queue', `document.querySelector('[aria-label="Up next"]')?.click()`, 2500],
      ['nowplaying', `document.querySelector('[aria-label="Up next"]')?.click(); __ytp.router.go({name:'now'})`, 4000],
      ['lyrics', `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 5000],
      [null, `console.log('ROW', document.querySelector('.np-row').scrollWidth, document.querySelector('.np-left').clientWidth)`, 0],
      [null, `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 1500],
      ['fullscreen', () => win.webContents.send('app:fullScreen', true), 4000],
      [null, () => win.webContents.send('app:fullScreen', false), 1500],
      ['album', `__ytp.router.go({name:'search', q:'random access memories'}); setTimeout(()=>document.querySelector('.card:not(.card-round)')?.click(), 5000)`, 11000],
      ['settings', `__ytp.router.go({name:'settings'}); setTimeout(()=>document.getElementById('appearance')?.scrollIntoView(), 1500)`, 3500],
      ['light', `window.ytp.settings.set({theme:'light'}); __ytp.router.go({name:'now'})`, 3500],
      [null, `window.ytp.settings.set({theme:'dynamic'})`, 1500]
    ];
    for (const [name, run, ms] of steps) {
      try {
        if (typeof run === 'function') run();
        else if (run) await js(run);
      } catch (e) {
        log.warn(`[devshot] step ${name} failed`, e);
      }
      await wait(ms);
      if (name) await still(name);
    }
    const m = openMini();
    m.setPosition(-3000, -3000);
    await wait(3000);
    await m.webContents.capturePage();
    await wait(400);
    writeFileSync(join(dir, 'mini.png'), (await m.webContents.capturePage()).toPNG());
    m.close();
    console.log('DEVSHOT_DONE');
    return;
  }
  if (process.env.YTP_SHOT_STEPS === 'np') {
    // Now Playing → lyrics mode transition (mid-animation frames) and the resizable divider.
    const drag = (from: number, to: number): string =>
      `(()=>{const d=document.querySelector('.np-divider');const r=d.getBoundingClientRect();const y=r.top+r.height/2;const o={bubbles:true,pointerId:1,button:0,clientY:y};d.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:${from}}));for(let i=1;i<=10;i++)d.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:${from}+(${to}-${from})*i/10}));d.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:${to}}));})()`;
    const np: [string, string, number][] = [
      ['np0search', `localStorage.removeItem('ytp.nowPlaying.split'); __ytp.router.go({name:'search', q:'laufey clockwork'})`, 7000],
      ['np1now', `document.querySelector('.search-songs .track-row')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); setTimeout(()=>__ytp.router.go({name:'now'}),1500)`, 9000],
      ['np2anim150', `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 150],
      ['np3anim350', '', 200],
      ['np4lyrics', '', 2500],
      ['np5wide', drag(460, 760), 1200],
      ['np6narrow', drag(760, 200), 1200],
      ['np7close150', `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 150],
      ['np8closed', '', 1500],
      ['np9reopen', `document.querySelector('[aria-label="Lyrics mode"]')?.click()`, 1500]
    ];
    for (const [name, code, ms] of np) {
      if (code) await js(code).catch((e) => log.warn(`[devshot] step ${name} failed`, e));
      await wait(ms);
      await shot(name);
    }
    console.log('DEVSHOT_DONE', await js(`localStorage.getItem('ytp.nowPlaying.split') + ' ' + __ytp.player.getSnapshot().track?.title`));
    return;
  }
  if (process.env.YTP_SHOT_STEPS === 'fs') {
    // Full screen layout. The window stays hidden: the renderer gets the 'app:fullScreen' event
    // directly instead of the window really going full screen over the user's desktop.
    const chrome = `JSON.stringify({fs:!!document.querySelector('.app.fullscreen'),tb:!!document.querySelector('.titlebar'),rail:!!document.querySelector('.rail'),bar:!!document.querySelector('.playerbar'),panel:!!document.querySelector('.sidepanel'),exit:!!document.querySelector('.fs-exit'),route:location.hash})`;
    const steps: [string, () => unknown, number][] = [
      ['fs0search', () => js(`__ytp.router.go({name:'search', q:${JSON.stringify(process.env.YTP_SHOT_Q ?? 'laufey clockwork')}})`), 7000],
      ['fs1home', () => js(`document.querySelector('.search-songs .track-row')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); document.querySelector('[aria-label="Up next"]')?.click(); __ytp.router.go({name:'home'})`), 8000],
      ['fs2on', () => win.webContents.send('app:fullScreen', true), 2000],
      // Wheel over the volume pill: the percentage bubble shows for a moment.
      ['fs2volume', () => js(`document.querySelector('.fs-volume input')?.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,bubbles:true}))`), 300],
      ['fs3lyrics', () => js(`document.querySelector('[aria-label="Lyrics mode"]')?.click()`), 2500],
      ['fs3b', () => undefined, 1500],
      ['fs4idle', () => js(`document.querySelector('[aria-label="Lyrics mode"]')?.click()`), 3500],
      ['fs4narrow', () => js(`document.head.insertAdjacentHTML('beforeend','<style id=t>.np-meta{width:90px}</style>')`), 700],
      ['fs4scroll', () => undefined, 1500],
      ['fs4wide', () => js(`document.getElementById('t').remove()`), 700],
      ['fs5off', () => win.webContents.send('app:fullScreen', false), 2000]
    ];
    for (const [name, run, ms] of steps) {
      await Promise.resolve(run()).catch((e) => log.warn(`[devshot] step ${name} failed`, e));
      await wait(ms);
      await shot(name);
      console.log('FS', name, await js(chrome + ` + ' idle=' + !!document.querySelector('.app.idle')`));
      console.log('MARQUEE', name, await js(`(()=>{const m=document.querySelector('.marquee');if(!m)return 'none';const t=m.querySelector('.marquee-track');return m.className+' box='+m.clientWidth+' text='+t.firstChild.offsetWidth+' anim='+getComputedStyle(t).animationDuration+' x='+new DOMMatrix(getComputedStyle(t).transform).m41.toFixed(1)+' sub='+getComputedStyle(document.querySelector('.np-sub')).opacity})()`));
      console.log('FSGEOM', name, await js(`JSON.stringify({vh:innerHeight,vw:innerWidth,lyrics:!!document.querySelector('.lyrics-mode'),...Object.fromEntries(['.np-left .ring','.np-meta h1','.np-sub','.np-controls > :first-child','.np-row'].map((q)=>{const e=document.querySelector(q);if(!e)return[q,null];const r=e.getBoundingClientRect();const c=getComputedStyle(e);const top=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return[q,[Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom),c.opacity,c.color,c.visibility,top&&(top.className.baseVal??top.className)]]}))})`));
    }
    console.log('DEVSHOT_DONE');
    return;
  }
  if (process.env.YTP_SHOT_STEPS === 'mini') {
    // Opens the mini player and leaves it up for manual click testing.
    const m = openMini();
    m.on('closed', () => console.log('MINI_CLOSED'));
    await wait(3000);
    // Park it off-screen; hit-testing is checked with WM_NCHITTEST, not real clicks.
    m.setPosition(-3000, -3000);
    await wait(500);
    const rects = await m.webContents.executeJavaScript(
      `JSON.stringify([...document.querySelectorAll('button, input')].map((e) => { const r = e.getBoundingClientRect(); return { label: e.getAttribute('aria-label'), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; }))`
    );
    const hwnd = m.getNativeWindowHandle();
    const handle = hwnd.length >= 8 ? hwnd.readBigUInt64LE(0).toString() : String(hwnd.readUInt32LE(0));
    console.log('MINI_INFO', JSON.stringify({ hwnd: handle, bounds: m.getBounds(), content: m.getContentBounds(), rects: JSON.parse(rects as string) }));
    await wait(Number(process.env.YTP_SHOT_WAIT ?? 90_000));
    console.log('DEVSHOT_DONE');
    return;
  }
  if (process.env.YTP_SHOT_STEPS === 'signin') {
    for (const [name, code, ms] of signin) {
      if (code) await js(code).catch((e) => log.warn(`[devshot] step ${name} failed`, e));
      await wait(ms);
      await shot(name);
    }
    console.log('DEVSHOT_DONE');
    return;
  }
  const steps: [string, string, number][] = process.env.YTP_SHOT_STEPS === 'phase2' ? phase2 : [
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
  if (process.env.YTP_SHOT_STEPS === 'phase2') {
    const m = openMini();
    await wait(4000);
    const img = await m.webContents.capturePage();
    writeFileSync(join(dir, 'mini.png'), img.toPNG());
    log.info('[devshot] mini');
    miniWindow()?.close();
  }
  const state = await js(`JSON.stringify({t:__ytp.player.getSnapshot().track?.title, playing:__ytp.player.getSnapshot().isPlaying, pos:__ytp.player.audio.currentTime, err:__ytp.player.getSnapshot().error})`);
  log.info('[devshot] state', state);
  console.log('DEVSHOT_DONE', state);
}
