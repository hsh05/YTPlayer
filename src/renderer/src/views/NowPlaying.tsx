import type { ReactNode } from 'react';
import { usePlayer, usePosition } from '../lib/hooks';
import { player } from '../player/PlayerService';
import { Art, Artists } from '../components/media';
import { LikeButtons, Ring, SeekBar, Transport } from '../components/shell';
import { openMenu } from '../ui/overlays';
import { trackMenu } from '../components/actions';
import { Mic2, Ellipsis } from '../components/icons';

/** Big orbit art. In lyrics mode the art shrinks to the left and lyrics take the center. */
export function NowPlaying({ lyricsMode, setLyricsMode, lyrics }: { lyricsMode: boolean; setLyricsMode: (v: boolean) => void; lyrics: ReactNode }): ReactNode {
  const s = usePlayer();
  const pos = usePosition();
  const t = s.track;
  if (!t)
    return (
      <div className="center-fill empty">
        <h3>Nothing playing</h3>
        <p className="dim">Pick something from Home or search.</p>
      </div>
    );
  const size = lyricsMode ? 260 : Math.min(420, Math.max(260, innerHeight - 360));
  return (
    <div className={`nowplaying ${lyricsMode ? 'lyrics-mode' : ''}`}>
      <div className="np-left">
        <Ring size={size + 28} stroke={4} value={s.duration ? pos / s.duration : 0} onSeek={(f) => player.seek(f * s.duration)}>
          <Art src={t.thumbnail} size={size} round className={`np-art ${s.isPlaying ? 'spin slow' : 'spin slow paused'}`} />
        </Ring>
        <div className="np-meta">
          <h1 title={t.title}>{t.title}</h1>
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
          </div>
        </div>
      </div>
      {lyricsMode && <div className="np-lyrics">{lyrics}</div>}
    </div>
  );
}
