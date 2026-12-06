import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePlayer, usePosition } from '../lib/hooks';
import { player } from '../player/PlayerService';
import { Art, Artists, Marquee } from '../components/media';
import { LikeButtons, Ring, SeekBar, Transport } from '../components/shell';
import { openMenu } from '../ui/overlays';
import { trackMenu } from '../components/actions';
import { Mic2, Ellipsis, Maximize, Minimize } from '../components/icons';

const SPLIT_KEY = 'ytp.nowPlaying.split';
const SPLIT_DEFAULT = 380;
const SPLIT_MIN = 320; // narrow enough for the art, wide enough for the control row
const LYRICS_MIN = 320;
const EXIT_MS = 600; // matches --dur-slow

const readSplit = (): number => {
  const v = Number(localStorage.getItem(SPLIT_KEY));
  return Number.isFinite(v) && v >= SPLIT_MIN ? v : SPLIT_DEFAULT;
};

/**
 * Big orbit art. In lyrics mode the art pane slides to the left and lyrics grow into the rest;
 * the border between them can be dragged (or moved with the arrow keys) and the width is remembered.
 */
export function NowPlaying({ lyricsMode, setLyricsMode, lyrics, fullscreen, onFullscreen }: {
  lyricsMode: boolean;
  setLyricsMode: (v: boolean) => void;
  lyrics: ReactNode;
  fullscreen: boolean;
  onFullscreen: () => void;
}): ReactNode {
  const s = usePlayer();
  const pos = usePosition();
  const root = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(readSplit);
  const [dragging, setDragging] = useState(false);
  const [, setVh] = useState(innerHeight);
  // Keep the lyrics mounted while they animate out.
  const [showLyrics, setShowLyrics] = useState(lyricsMode);
  useEffect(() => {
    if (lyricsMode) {
      setShowLyrics(true);
      return;
    }
    const id = setTimeout(() => setShowLyrics(false), EXIT_MS);
    return () => clearTimeout(id);
  }, [lyricsMode]);
  useEffect(() => {
    const onResize = (): void => setVh(innerHeight);
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);

  const maxSplit = (): number => Math.max(SPLIT_MIN, (root.current?.clientWidth ?? 1200) - LYRICS_MIN - 40);
  const clampSplit = (v: number): number => Math.round(Math.min(maxSplit(), Math.max(SPLIT_MIN, v)));
  const commit = (v: number): void => {
    const c = clampSplit(v);
    setSplit(c);
    localStorage.setItem(SPLIT_KEY, String(c));
  };

  const t = s.track;
  if (!t)
    return (
      <div className="center-fill empty">
        <h3>Nothing playing</h3>
        <p className="dim">Pick something from Home or search.</p>
      </div>
    );

  // Height left over for the title and controls; full screen has no title bar or player bar to share it with.
  const chrome = fullscreen ? 320 : 360;
  const full = Math.min(fullscreen ? 600 : 420, Math.max(260, innerHeight - chrome));
  const effSplit = clampSplit(split);
  // In lyrics mode the art follows the pane width, but never outgrows the full-size layout.
  const size = lyricsMode ? Math.max(160, Math.min(full, effSplit - 100, innerHeight - chrome - 60)) : full;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const left = root.current!.getBoundingClientRect().left;
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events have no active pointer */
    }
    setDragging(true);
    const move = (ev: PointerEvent): void => setSplit(clampSplit(ev.clientX - left - 20));
    const up = (ev: PointerEvent): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setDragging(false);
      commit(ev.clientX - left - 20);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div
      ref={root}
      className={`nowplaying ${lyricsMode ? 'lyrics-mode' : ''} ${dragging ? 'dragging' : ''}`}
      style={{ '--np-split': `${effSplit}px` } as React.CSSProperties}
    >
      <div className="np-left">
        <Ring size={size + 28} stroke={4} value={s.duration ? pos / s.duration : 0} onSeek={(f) => player.seek(f * s.duration)}>
          <Art src={t.thumbnail} size={size} round className={`np-art ${s.isPlaying ? 'spin slow' : 'spin slow paused'}`} />
        </Ring>
        <div className="np-meta">
          <h1>
            <Marquee text={t.title} />
          </h1>
          <div className="np-sub">
            <Artists t={t} />
            {t.album?.name ? ` · ${t.album.name}` : ''}
          </div>
        </div>
        <div className="np-controls">
          <SeekBar />
          <div className="np-row">
            <LikeButtons />
            <Transport big />
            <button className={`icon-btn ${lyricsMode ? 'on' : ''}`} aria-label="Lyrics mode" aria-pressed={lyricsMode} title="Lyrics" onClick={() => setLyricsMode(!lyricsMode)}>
              <Mic2 size={18} />
            </button>
            <button className="icon-btn" aria-label="More" onClick={(e) => openMenu(e, trackMenu(t))}>
              <Ellipsis size={18} />
            </button>
            <button className={`icon-btn np-fs ${fullscreen ? 'on' : ''}`} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen (F11)'} onClick={onFullscreen}>
              {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
        </div>
      </div>
      <div
        className="np-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize lyrics"
        aria-valuemin={SPLIT_MIN}
        aria-valuemax={maxSplit()}
        aria-valuenow={effSplit}
        tabIndex={lyricsMode ? 0 : -1}
        title="Drag to resize · double-click to reset"
        onPointerDown={startDrag}
        onDoubleClick={() => commit(SPLIT_DEFAULT)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 80 : 20;
          if (e.key === 'ArrowLeft') commit(effSplit - step);
          else if (e.key === 'ArrowRight') commit(effSplit + step);
          else if (e.key === 'Home') commit(SPLIT_MIN);
          else if (e.key === 'End') commit(maxSplit());
          else return;
          e.preventDefault();
        }}
      />
      <div className="np-lyrics" aria-hidden={!lyricsMode}>
        {showLyrics && <div className="np-lyrics-inner">{lyrics}</div>}
      </div>
    </div>
  );
}
