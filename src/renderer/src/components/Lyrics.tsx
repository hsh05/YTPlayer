import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePlayer, usePosition, useSettings } from '../lib/hooks';
import { useLyrics } from '../lib/lyrics';
import { player } from '../player/PlayerService';
import { Mic2, Minus, Plus, RotateCcw } from './icons';
import { Loading } from './media';

/** Synced lyrics: highlight + auto-scroll, click a line to seek, ±0.5 s offset saved per track. */
export function Lyrics({ big }: { big?: boolean }): ReactNode {
  const s = usePlayer();
  const t = s.track;
  const settings = useSettings();
  const res = useLyrics(t, s.duration);
  const pos = usePosition();
  const box = useRef<HTMLDivElement>(null);
  const userScrollUntil = useRef(0);
  const offset = (t && settings?.lyrics.offsets[t.videoId]) || 0;

  const lines = res.state === 'done' && res.lyrics ? res.lyrics.lines : [];
  const synced = res.state === 'done' && !!res.lyrics?.synced;
  let active = -1;
  if (synced) for (let i = 0; i < lines.length; i++) if ((lines[i].time ?? 0) + offset <= pos + 0.15) active = i;

  // Keep the active line centered unless the user scrolled in the last few seconds.
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (!el || !box.current || Date.now() < userScrollUntil.current) return;
    const b = box.current;
    b.scrollTo({ top: el.offsetTop - b.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }, [active, big]);

  const [showOffset, setShowOffset] = useState(false);
  const setOffset = (v: number): void => void (t && window.ytp.lyrics.setOffset(t.videoId, v));

  if (!t)
    return (
      <div className="center-fill empty">
        <Mic2 size={28} />
        <p className="dim">Play something to see its lyrics.</p>
      </div>
    );
  if (res.state === 'loading') return <Loading />;
  if (res.state === 'error' || !res.lyrics || !lines.length)
    return (
      <div className="center-fill empty">
        <Mic2 size={28} />
        <h3>No lyrics found</h3>
        <p className="dim">{res.state === 'error' ? `Couldn't load lyrics: ${res.error}` : 'Neither LRCLIB nor YouTube Music has lyrics for this track.'}</p>
        <button className="btn small ghost" onClick={res.retry}>
          <RotateCcw size={14} /> Try again
        </button>
      </div>
    );

  return (
    <div className={`lyrics ${big ? 'big' : ''} ${synced ? 'synced' : 'unsynced'}`}>
      <div
        className="lyrics-scroll"
        ref={box}
        onWheel={() => (userScrollUntil.current = Date.now() + 4000)}
        onPointerDown={() => (userScrollUntil.current = Date.now() + 4000)}
      >
        <div className="lyrics-pad" />
        {lines.map((l, i) =>
          synced ? (
            <button
              key={i}
              data-i={i}
              className={`lyric-line ${i === active ? 'active' : i < active ? 'past' : ''} ${l.text ? '' : 'gap'}`}
              onClick={() => {
                userScrollUntil.current = 0;
                player.seek(Math.max(0, (l.time ?? 0) + offset));
              }}
            >
              {l.text || '♪'}
            </button>
          ) : (
            <p key={i} className="lyric-line plain">
              {l.text || ' '}
            </p>
          )
        )}
        <div className="lyrics-pad" />
      </div>
      <div className="lyrics-foot">
        <span className="dim small">
          {res.lyrics.source === 'lrclib' ? 'LRCLIB' : 'YouTube Music'}
          {synced ? '' : ' · not synced'}
        </span>
        {synced && (
          <div className="lyrics-offset">
            {showOffset || offset ? (
              <>
                <button className="icon-btn tiny" aria-label="Lyrics earlier by 0.5 seconds" title="Earlier (−0.5 s)" onClick={() => setOffset(offset - 0.5)}>
                  <Minus size={14} />
                </button>
                <button className="offset-val" title="Reset offset" onClick={() => setOffset(0)}>
                  {offset > 0 ? '+' : ''}
                  {offset.toFixed(1)} s
                </button>
                <button className="icon-btn tiny" aria-label="Lyrics later by 0.5 seconds" title="Later (+0.5 s)" onClick={() => setOffset(offset + 0.5)}>
                  <Plus size={14} />
                </button>
              </>
            ) : (
              <button className="btn small ghost" onClick={() => setShowOffset(true)}>
                Sync offset
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
