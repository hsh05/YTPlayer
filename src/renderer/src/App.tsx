import { useEffect, useState, type ReactNode } from 'react';
import type { AuthState } from '@shared/types';
import { router, parseRoute, useRoute } from './lib/router';
import { Backdrop, PlayerBar, Rail, SidePanel, TitleBar, VolumeControl } from './components/shell';
import { Overlays } from './ui/overlays';
import { Lyrics } from './components/Lyrics';
import { Home } from './views/Home';
import { Search } from './views/Search';
import { Library } from './views/Library';
import { Collection } from './views/Collection';
import { Artist } from './views/Artist';
import { NowPlaying } from './views/NowPlaying';
import { SignIn } from './views/SignIn';
import { Settings } from './views/Settings';
import { CircleAlert, Download, Minimize } from './components/icons';
import { useUpdates } from './views/SettingsSections';

export function App(): ReactNode {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [panel, setPanel] = useState<'queue' | 'lyrics' | null>(null);
  const [lyricsMode, setLyricsMode] = useState(false);
  const { route } = useRoute();
  const update = useUpdates();
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // "Sign in again" from the expired-session banner: show the full sign-in screen (it has the
  // paste-a-browser-session fallback for when Google blocks the in-app window).
  const [reauth, setReauth] = useState(false);
  useEffect(() => {
    if (!auth?.expired) setReauth(false);
  }, [auth?.expired]);
  const idle = useIdle(fullscreen);

  useEffect(() => {
    window.ytp.auth.state().then(setAuth, () => setAuth({ signedIn: false }));
    const offAuth = window.ytp.auth.onChanged(setAuth);
    const offNav = window.ytp.app.onNavigate((r) => {
      const parsed = parseRoute(r);
      if (parsed) router.go(parsed);
    });
    const offFs = window.ytp.app.onFullScreen((on) => {
      setFullscreen(on);
      if (on) router.go({ name: 'now' });
    });
    return () => {
      offAuth();
      offNav();
      offFs();
    };
  }, []);

  // F11 toggles full screen; Esc leaves it (an open menu or dialog gets it first).
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'F11' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (auth?.signedIn) void window.ytp.app.setFullScreen(!fullscreen);
      } else if (e.key === 'Escape' && fullscreen && !e.defaultPrevented && !document.querySelector('[role="menu"], [role="dialog"]')) {
        void window.ytp.app.setFullScreen(false);
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [fullscreen, auth?.signedIn]);

  if (!auth) return <div className="app boot" />;
  if (!auth.signedIn || (reauth && auth.expired))
    return (
      <div className="app">
        <Backdrop />
        <TitleBarMinimal />
        <SignIn expired={auth.expired} onCancel={auth.signedIn ? () => setReauth(false) : undefined} />
        <Overlays />
      </div>
    );

  const toggleFullscreen = (): void => void window.ytp.app.setFullScreen(!fullscreen);
  const nowPlaying = <NowPlaying lyricsMode={lyricsMode} setLyricsMode={setLyricsMode} lyrics={<Lyrics big />} fullscreen={fullscreen} onFullscreen={toggleFullscreen} />;

  // Full screen: only Now Playing over the backdrop. No title bar, rail, side panel or player bar.
  if (fullscreen)
    return (
      <div className={`app fullscreen ${idle ? 'idle' : ''}`}>
        <Backdrop />
        <main className="content">{nowPlaying}</main>
        <VolumeControl className="fs-volume glass" />
        <button className="icon-btn fs-exit glass" aria-label="Exit full screen" title="Exit full screen (Esc)" onClick={toggleFullscreen}>
          <Minimize size={18} />
        </button>
        <Overlays />
      </div>
    );

  let view: ReactNode;
  switch (route.name) {
    case 'home':
      view = <Home />;
      break;
    case 'search':
      view = <Search q={route.q} />;
      break;
    case 'library':
      view = <Library />;
      break;
    case 'playlist':
    case 'album':
      view = <Collection id={route.id} kind={route.name} />;
      break;
    case 'artist':
      view = <Artist id={route.id} />;
      break;
    case 'now':
      view = nowPlaying;
      break;
    case 'settings':
      view = <Settings auth={auth} section={route.section} />;
      break;
  }
  const showPanel = panel && !(route.name === 'now' && lyricsMode && panel === 'lyrics');

  return (
    <div className={`app ${showPanel ? 'with-panel' : ''}`}>
      <Backdrop />
      <TitleBar />
      <Rail />
      <main className="content" key={JSON.stringify(route)}>
        {auth.expired && (
          <div className="banner glass">
            <CircleAlert size={16} /> Your Google session expired.
            <button className="btn small primary" onClick={() => setReauth(true)}>
              Sign in again
            </button>
          </div>
        )}
        {update?.state === 'ready' && !updateDismissed && (
          <div className="banner glass">
            <Download size={16} /> YTPlayer {update.version} is ready.
            <button className="btn small primary" onClick={() => void window.ytp.updates.install()}>
              Restart to update
            </button>
            <button className="btn small ghost" onClick={() => setUpdateDismissed(true)}>
              Later
            </button>
          </div>
        )}
        {view}
      </main>
      {showPanel && <SidePanel tab={panel} setTab={setPanel} lyrics={<Lyrics />} />}
      <PlayerBar panel={panel} setPanel={setPanel} onFullscreen={toggleFullscreen} />
      <Overlays />
    </div>
  );
}

function TitleBarMinimal(): ReactNode {
  return (
    <header className="titlebar">
      <div className="tb-brand">
        <span className="logo-dot" />
        YTPlayer
      </div>
      <div className="tb-drag" />
    </header>
  );
}

/** True after a few seconds without mouse or key activity while `on`; used to hide the cursor and exit button. */
function useIdle(on: boolean, ms = 1500): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!on) {
      setIdle(false);
      return;
    }
    let t = setTimeout(() => setIdle(true), ms);
    const wake = (): void => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), ms);
    };
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    evs.forEach((e) => addEventListener(e, wake, { passive: true }));
    return () => {
      clearTimeout(t);
      evs.forEach((e) => removeEventListener(e, wake));
    };
  }, [on, ms]);
  return idle;
}
