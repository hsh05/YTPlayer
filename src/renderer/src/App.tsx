import { useEffect, useState, type ReactNode } from 'react';
import type { AuthState } from '@shared/types';
import { router, parseRoute, useRoute } from './lib/router';
import { Backdrop, PlayerBar, Rail, SidePanel, TitleBar } from './components/shell';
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
import { CircleAlert, Download } from './components/icons';
import { useUpdates } from './views/SettingsSections';

export function App(): ReactNode {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [panel, setPanel] = useState<'queue' | 'lyrics' | null>(null);
  const [lyricsMode, setLyricsMode] = useState(false);
  const { route } = useRoute();
  const update = useUpdates();
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    window.ytp.auth.state().then(setAuth, () => setAuth({ signedIn: false }));
    const offAuth = window.ytp.auth.onChanged(setAuth);
    const offNav = window.ytp.app.onNavigate((r) => {
      const parsed = parseRoute(r);
      if (parsed) router.go(parsed);
    });
    return () => {
      offAuth();
      offNav();
    };
  }, []);

  if (!auth) return <div className="app boot" />;
  if (!auth.signedIn)
    return (
      <div className="app">
        <Backdrop />
        <TitleBarMinimal />
        <SignIn expired={auth.expired} />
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
      view = <NowPlaying lyricsMode={lyricsMode} setLyricsMode={setLyricsMode} lyrics={<Lyrics big />} />;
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
            <button className="btn small primary" onClick={() => void window.ytp.auth.signIn()}>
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
      <PlayerBar panel={panel} setPanel={setPanel} />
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
