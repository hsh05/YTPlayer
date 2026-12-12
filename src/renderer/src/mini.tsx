// Mini player: an always-on-top remote for the main window's player. It has no audio of its own;
// state arrives from the main-process hub and commands go back through it.
import { createRoot } from 'react-dom/client';
import { useEffect, useState, type ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './styles/theme.css';
import './styles/mini.css';
import type { PlayerCommand, PlayerState, ThemeInfo } from '@shared/types';
import { Heart, Maximize2, Pause, Play, SkipBack, SkipForward, X } from './components/icons';
import { fmtTime, sized } from './lib/format';

const cmd = (c: PlayerCommand): void => window.ytp.player.command(c);

function useHubState(): PlayerState | null {
  const [s, setS] = useState<PlayerState | null>(null);
  useEffect(() => {
    void window.ytp.player.current().then(setS);
    return window.ytp.player.onState(setS);
  }, []);
  return s;
}

function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now());
  // 4×/s while focused, once a second while another app (a game) has focus.
  const [focused, setFocused] = useState(document.hasFocus());
  useEffect(() => {
    const f = (): void => setFocused(document.hasFocus());
    addEventListener('focus', f);
    addEventListener('blur', f);
    return () => (removeEventListener('focus', f), removeEventListener('blur', f));
  }, []);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), focused ? 250 : 1000);
    return () => clearInterval(id);
  }, [on, focused]);
  return now;
}

/** Same theme as the main window (variables + accent from art for Dynamic). */
function useTheme(thumb?: string): void {
  const [themes, setThemes] = useState<ThemeInfo[]>([]);
  const [id, setId] = useState('dynamic');
  const [accent, setAccent] = useState<string | null>(null);
  useEffect(() => {
    void window.ytp.themes.list().then(setThemes);
    void window.ytp.settings.get().then((s) => setId(s.theme));
    const a = window.ytp.themes.onChanged(setThemes);
    const b = window.ytp.settings.onChanged((s) => setId(s.theme));
    return () => (a(), b());
  }, []);
  const t = themes.find((x) => x.id === id);
  useEffect(() => {
    if (!t?.dynamic || !thumb) return setAccent(null);
    void window.ytp.themes.artColor(thumb).then((c) => setAccent(c?.accent ?? null), () => setAccent(null));
  }, [t?.dynamic, thumb]);
  useEffect(() => {
    const root = document.documentElement.style;
    root.cssText = '';
    for (const [k, v] of Object.entries(t?.variables ?? {})) root.setProperty(k, v);
    if (accent) root.setProperty('--accent', accent);
  }, [t, accent]);
}

function Mini(): ReactNode {
  const s = useHubState();
  const now = useNow(!!s?.isPlaying);
  const [drag, setDrag] = useState<number | null>(null);
  const t = s?.track;
  useTheme(t?.thumbnail);
  const pos = s ? (s.isPlaying ? Math.min(s.duration, s.position + (now - s.at) / 1000) : s.position) : 0;
  const shown = drag ?? pos;

  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.code === 'Space') (e.preventDefault(), cmd({ type: 'toggle' }));
      else if (e.key === 'ArrowRight' && e.ctrlKey) cmd({ type: 'next' });
      else if (e.key === 'ArrowLeft' && e.ctrlKey) cmd({ type: 'prev' });
      else if (e.key === 'Escape') void window.ytp.app.closeMini();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  return (
    <div className="mini">
      <div className="mini-bg" style={t?.thumbnail ? { backgroundImage: `url("${sized(t.thumbnail, 120)}")` } : undefined} />
      {t?.thumbnail ? <img className="mini-art" src={sized(t.thumbnail, 226)} alt="" draggable={false} /> : <div className="mini-art empty" />}
      <div className="mini-body">
        <div className="mini-top">
          <div className="mini-meta">
            <b title={t?.title}>{t?.title ?? 'Nothing playing'}</b>
            <span>{t ? t.artists.map((a) => a.name).join(', ') : 'YTPlayer'}</span>
          </div>
          <div className="mini-win">
            <button aria-label="Open YTPlayer" title="Open YTPlayer" onClick={() => void window.ytp.app.showMain()}>
              <Maximize2 size={13} />
            </button>
            <button aria-label="Close mini player" title="Close" onClick={() => void window.ytp.app.closeMini()}>
              <X size={14} />
            </button>
          </div>
        </div>
        <div className="mini-controls">
          <button aria-label={s?.likeStatus === 'LIKE' ? 'Remove like' : 'Like'} className={s?.likeStatus === 'LIKE' ? 'on' : ''} disabled={!t} onClick={() => cmd({ type: 'like' })}>
            <Heart size={16} fill={s?.likeStatus === 'LIKE' ? 'currentColor' : 'none'} />
          </button>
          <button aria-label="Previous" disabled={!t} onClick={() => cmd({ type: 'prev' })}>
            <SkipBack size={18} fill="currentColor" />
          </button>
          <button className="mini-play" aria-label={s?.isPlaying ? 'Pause' : 'Play'} disabled={!t} onClick={() => cmd({ type: 'toggle' })}>
            {s?.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <button aria-label="Next" disabled={!t} onClick={() => cmd({ type: 'next' })}>
            <SkipForward size={18} fill="currentColor" />
          </button>
          <span className="mini-time">
            {fmtTime(shown)} / {fmtTime(s?.duration ?? 0)}
          </span>
        </div>
        <input
          className="mini-seek"
          type="range"
          min={0}
          max={Math.max(1, s?.duration ?? 1)}
          step={0.5}
          value={shown}
          disabled={!t || !s?.duration}
          aria-label="Seek"
          style={{ ['--p' as string]: `${s?.duration ? (shown / s.duration) * 100 : 0}%` }}
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={() => {
            if (drag !== null) cmd({ type: 'seek', position: drag });
            setDrag(null);
          }}
          onKeyUp={() => {
            if (drag !== null) cmd({ type: 'seek', position: drag });
            setDrag(null);
          }}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Mini />);
