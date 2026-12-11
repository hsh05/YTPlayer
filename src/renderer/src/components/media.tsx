import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Music, Play, Pause } from './icons';
import type { MediaItem, Shelf as ShelfT, Track } from '@shared/types';
import { player } from '../player/PlayerService';
import { usePlayer } from '../lib/hooks';
import { router } from '../lib/router';
import { artistNames, fmtTime, sized } from '../lib/format';
import { openMenu } from '../ui/overlays';
import { itemMenu, openItem, playCollection, trackMenu } from './actions';

/**
 * Cover art. Google's image host throttles bursts (429), so:
 * - the largest size that has loaded for each src is remembered app-wide, and reused whenever it is big
 *   enough, so resizing (lyrics mode, full screen) or remounting doesn't ask for the image again;
 * - while a bigger size loads, or if it fails, the remembered one stays underneath instead of a placeholder;
 * - a failed load is retried with backoff instead of giving up for good.
 */
const loadedArt = new Map<string, { px: number; url: string }>();
const ART_RETRIES = 3;
export function Art({ src, size, round, className = '' }: { src?: string; size: number; round?: boolean; className?: string }): ReactNode {
  const px = Math.min(544, Math.ceil((size * devicePixelRatio) / 96) * 96);
  const cached = src ? loadedArt.get(src) : undefined;
  const url = cached && cached.px >= px ? cached.url : sized(src, px);
  const under = cached && cached.url !== url ? cached.url : undefined;
  const [st, setSt] = useState({ url, tries: 0, err: false });
  if (st.url !== url) setSt({ url, tries: 0, err: false });
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onError = (): void => {
    const failed = url;
    const tries = st.tries;
    setSt((p) => (p.url === failed ? { ...p, err: true } : p));
    if (tries >= ART_RETRIES) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSt((p) => (p.url === failed ? { url: failed, tries: p.tries + 1, err: false } : p)), 2000 * 2 ** tries);
  };
  const onLoad = (): void => {
    if (!src || !url || (cached && cached.px >= px)) return;
    loadedArt.delete(src);
    loadedArt.set(src, { px, url });
    if (loadedArt.size > 1000) loadedArt.delete(loadedArt.keys().next().value!);
  };
  const live = url && st.url === url && !st.err;
  return (
    <div
      className={`art ${round ? 'round' : ''} ${className}`}
      style={{ width: size, height: size, ...(under ? { backgroundImage: `url("${under}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : null) }}
    >
      {live ? (
        <img key={`${url}#${st.tries}`} src={url} alt="" loading={size >= 100 ? 'lazy' : 'eager'} draggable={false} onLoad={onLoad} onError={onError} />
      ) : under ? null : (
        <Music size={size * 0.38} />
      )}
    </div>
  );
}

export function Artists({ t }: { t: Track }): ReactNode {
  return (
    <>
      {t.artists.map((a, i) => (
        <span key={i}>
          {i > 0 && ', '}
          {a.id ? (
            <a
              className="link"
              onClick={(e) => {
                e.stopPropagation();
                router.go({ name: 'artist', id: a.id! });
              }}
            >
              {a.name}
            </a>
          ) : (
            a.name
          )}
        </span>
      ))}
    </>
  );
}

/** A vertical list of tracks (playlist, album, search songs). */
export const TrackList = memo(function TrackList({
  tracks,
  playlistId,
  showArt = true,
  numbered = false,
  onRemove
}: {
  tracks: Track[];
  playlistId?: string;
  showArt?: boolean;
  numbered?: boolean;
  onRemove?: (t: Track, i: number) => void;
}): ReactNode {
  const s = usePlayer();
  const current = s.track?.videoId;
  return (
    <div className="tracklist" role="list">
      {tracks.map((t, i) => {
        const active = t.videoId === current;
        return (
          <div
            key={`${t.videoId}-${i}`}
            role="listitem"
            tabIndex={0}
            className={`track-row ${active ? 'active' : ''}`}
            onDoubleClick={() => player.playTracks(tracks, i, { playlistId })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') player.playTracks(tracks, i, { playlistId });
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                const r = e.currentTarget.getBoundingClientRect();
                openMenu({ clientX: r.left + 40, clientY: r.bottom, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }, trackMenu(t, { onRemove: onRemove && (() => onRemove(t, i)) }));
              }
            }}
            onContextMenu={(e) => openMenu(e, trackMenu(t, { onRemove: onRemove && (() => onRemove(t, i)) }))}
          >
            <button
              className="track-lead"
              tabIndex={-1}
              aria-label={active && s.isPlaying ? 'Pause' : 'Play'}
              onClick={() => (active ? player.toggle() : player.playTracks(tracks, i, { playlistId }))}
            >
              {showArt ? <Art src={t.thumbnail} size={40} /> : <span className="track-num">{numbered ? i + 1 : ''}</span>}
              <span className="track-lead-icon">{active && s.isPlaying ? <Pause size={16} /> : <Play size={16} />}</span>
              {active && s.isPlaying && <span className="eq" aria-hidden><i /><i /><i /></span>}
            </button>
            <div className="track-main">
              <div className="track-title">
                {t.title}
                {t.explicit && <span className="explicit" title="Explicit">E</span>}
              </div>
              <div className="track-sub">
                <Artists t={t} />
              </div>
            </div>
            <div className="track-album">
              {t.album?.id ? (
                <a className="link" onClick={() => router.go({ name: 'album', id: t.album!.id! })}>
                  {t.album.name}
                </a>
              ) : (
                t.album?.name
              )}
            </div>
            <div className="track-dur">{t.durationSec ? fmtTime(t.durationSec) : ''}</div>
          </div>
        );
      })}
    </div>
  );
});

export function Card({ it }: { it: MediaItem }): ReactNode {
  const round = it.kind === 'artist';
  const playable = it.kind !== 'artist';
  return (
    <div
      className={`card ${round ? 'card-round' : ''}`}
      tabIndex={0}
      role="button"
      onClick={() => openItem(it)}
      onKeyDown={(e) => e.key === 'Enter' && openItem(it)}
      onContextMenu={(e) => openMenu(e, itemMenu(it))}
      title={it.subtitle ? `${it.title} · ${it.subtitle}` : it.title}
    >
      <div className="card-art">
        <Art src={it.thumbnail} size={168} round={round} />
        {playable && (
          <button
            className="card-play"
            tabIndex={-1}
            aria-label={`Play ${it.title}`}
            onClick={(e) => {
              e.stopPropagation();
              if (it.track) void player.playRadio(it.track);
              else void playCollection(it);
            }}
          >
            <Play size={20} fill="currentColor" />
          </button>
        )}
      </div>
      <div className="card-title">{it.title}</div>
      {it.subtitle && <div className="card-sub">{it.subtitle}</div>}
    </div>
  );
}

export function Shelf({ shelf }: { shelf: ShelfT }): ReactNode {
  const songs = shelf.items.filter((i) => i.track);
  // Shelves made only of songs read better as a compact grid of rows.
  if (songs.length === shelf.items.length && songs.length > 4) {
    const tracks = songs.map((s) => s.track!);
    return (
      <section className="shelf">
        <h2>{shelf.title}</h2>
        <div className="song-grid">
          {tracks.slice(0, 12).map((t, i) => (
            <div
              key={t.videoId + i}
              className="song-chip"
              tabIndex={0}
              role="button"
              onClick={() => void player.playRadio(t)}
              onKeyDown={(e) => e.key === 'Enter' && void player.playRadio(t)}
              onContextMenu={(e) => openMenu(e, trackMenu(t))}
            >
              <Art src={t.thumbnail} size={44} />
              <div>
                <div className="track-title">{t.title}</div>
                <div className="track-sub">{artistNames(t)}</div>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="shelf">
      <h2>{shelf.title}</h2>
      <div className="card-row">
        {shelf.items.map((it, i) => (
          <Card key={it.id + i} it={it} />
        ))}
      </div>
    </section>
  );
}

export function Loading(): ReactNode {
  return (
    <div className="center-fill">
      <div className="spinner" />
    </div>
  );
}

export function ErrorState({ error, retry }: { error: string; retry?: () => void }): ReactNode {
  if (error === 'SESSION_EXPIRED')
    return (
      <div className="center-fill empty">
        <h3>Session expired</h3>
        <p className="dim">Sign in again to keep listening.</p>
        <button className="btn primary" onClick={() => void window.ytp.auth.signIn()}>
          Sign in
        </button>
      </div>
    );
  return (
    <div className="center-fill empty">
      <h3>Something went wrong</h3>
      <p className="dim">{error}</p>
      {retry && (
        <button className="btn" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

const MARQUEE_GAP = 64; // px between the end of the text and its repeat
const MARQUEE_SPEED = 35; // px per second
const MARQUEE_HOLD = 0.2; // share of each loop spent paused at the start

/**
 * One line of text. If it is wider than its box it scrolls slowly to the left and loops,
 * pausing at the start of each loop; otherwise it just sits there.
 */
export function Marquee({ text }: { text: string }): ReactNode {
  const box = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0); // text width while it overflows, else 0
  useLayoutEffect(() => {
    const b = box.current;
    const f = first.current;
    if (!b || !f) return;
    const measure = (): void => {
      const w = f.offsetWidth;
      setWidth(w > b.clientWidth + 1 ? w : 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(f); // the font size changes in lyrics mode
    return () => ro.disconnect();
  }, [text]);
  const dist = width + MARQUEE_GAP;
  return (
    <span ref={box} className={`marquee ${width ? 'on' : ''}`} title={text}>
      <span
        className="marquee-track"
        key={text}
        style={width ? ({ '--mq-shift': `${-dist}px`, animationDuration: `${dist / MARQUEE_SPEED / (1 - MARQUEE_HOLD)}s` } as React.CSSProperties) : undefined}
      >
        <span ref={first}>{text}</span>
        {width > 0 && (
          <span className="marquee-copy" aria-hidden style={{ paddingLeft: MARQUEE_GAP }}>
            {text}
          </span>
        )}
      </span>
    </span>
  );
}
