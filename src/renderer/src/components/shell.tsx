import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft, ChevronRight, Home, Library, Search, Settings, ListMusic, Mic2, Play, Pause, SkipBack, SkipForward,
  Shuffle, Repeat, Repeat1, Volume1, Volume2, VolumeX, Heart, ThumbsDown, Maximize2, Maximize, PictureInPicture2, X, GripVertical, CircleAlert
} from './icons';
import { player } from '../player/PlayerService';
import { usePlayer, usePosition } from '../lib/hooks';
import { router, useRoute } from '../lib/router';
import { fmtTime, sized } from '../lib/format';
import { openMenu } from '../ui/overlays';
import { Art, Artists } from './media';
import { trackMenu } from './actions';

// ---------- backdrop: blurred album art that crossfades between tracks ----------

export function Backdrop(): ReactNode {
  const s = usePlayer();
  const url = sized(s.track?.thumbnail, 226);
  const [layers, setLayers] = useState<{ url: string; key: number }[]>([]);
  useEffect(() => {
    if (!url) return;
    setLayers((l) => (l[l.length - 1]?.url === url ? l : [...l.slice(-1), { url, key: Date.now() }]));
  }, [url]);
  return (
    <div className="backdrop" aria-hidden>
      {layers.map((l, i) => (
        <div key={l.key} className={`backdrop-art ${i < layers.length - 1 ? 'out' : ''}`} style={{ backgroundImage: `url("${l.url}")` }} />
      ))}
      <div className="backdrop-dim" />
    </div>
  );
}

// ---------- title bar: drag region, history, search ----------

export function TitleBar(): ReactNode {
  const { route, canBack, canForward } = useRoute();
  const [q, setQ] = useState(route.name === 'search' ? route.q : '');
  const [sugg, setSugg] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (route.name === 'search') setQ(route.q);
  }, [route]);
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.ctrlKey && e.key.toLowerCase() === 'l') || (e.key === '/' && !isTyping())) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
      if (e.altKey && e.key === 'ArrowLeft') router.back();
      if (e.altKey && e.key === 'ArrowRight') router.forward();
    };
    const m = (e: MouseEvent): void => {
      if (e.button === 3) router.back();
      if (e.button === 4) router.forward();
    };
    addEventListener('keydown', k);
    addEventListener('mouseup', m);
    return () => {
      removeEventListener('keydown', k);
      removeEventListener('mouseup', m);
    };
  }, []);
  useEffect(() => {
    const term = q.trim();
    if (!term || !open) return setSugg([]);
    const t = setTimeout(() => window.ytp.music.suggestions(term).then(setSugg, () => setSugg([])), 160);
    return () => clearTimeout(t);
  }, [q, open]);

  const submit = (term: string): void => {
    if (!term.trim()) return;
    setQ(term);
    setOpen(false);
    input.current?.blur();
    router.go({ name: 'search', q: term.trim() });
  };

  return (
    <header className="titlebar">
      <div className="tb-brand">
        <span className="logo-dot" />
        YTPlayer
      </div>
      <div className="tb-nav">
        <button className="icon-btn" aria-label="Back" disabled={!canBack} onClick={router.back}>
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn" aria-label="Forward" disabled={!canForward} onClick={router.forward}>
          <ChevronRight size={18} />
        </button>
      </div>
      <form
        className={`search ${open && sugg.length ? 'open' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          submit(sel >= 0 ? sugg[sel] : q);
        }}
      >
        <Search size={16} className="search-icon" />
        <input
          ref={input}
          value={q}
          placeholder="Search songs, albums, artists, playlists"
          aria-label="Search"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(sugg.length - 1, s + 1)));
            if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(-1, s - 1)));
            if (e.key === 'Escape') (setOpen(false), input.current?.blur());
          }}
        />
        {q && (
          <button type="button" className="icon-btn search-clear" aria-label="Clear search" onClick={() => (setQ(''), input.current?.focus())}>
            <X size={14} />
          </button>
        )}
        {open && sugg.length > 0 && (
          <div className="suggestions glass" role="listbox">
            {sugg.map((s, i) => (
              <button type="button" key={s} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseDown={() => submit(s)}>
                <Search size={14} /> {s}
              </button>
            ))}
          </div>
        )}
      </form>
      <div className="tb-drag" />
    </header>
  );
}

const isTyping = (): boolean => {
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable);
};

// ---------- icon rail ----------

export function Rail(): ReactNode {
  const { route } = useRoute();
  const items = [
    { name: 'home', label: 'Home', icon: <Home size={20} /> },
    { name: 'library', label: 'Library', icon: <Library size={20} /> },
    { name: 'now', label: 'Now playing', icon: <Mic2 size={20} /> }
  ] as const;
  return (
    <nav className="rail glass" aria-label="Main">
      {items.map((it) => (
        <button
          key={it.name}
          className={`rail-btn ${route.name === it.name ? 'active' : ''}`}
          aria-label={it.label}
          title={it.label}
          onClick={() => router.go({ name: it.name })}
        >
          {it.icon}
        </button>
      ))}
      <div className="rail-spacer" />
      <button
        className={`rail-btn ${route.name === 'settings' ? 'active' : ''}`}
        aria-label="Settings"
        title="Settings"
        onClick={() => router.go({ name: 'settings' })}
      >
        <Settings size={20} />
      </button>
    </nav>
  );
}

// ---------- progress ring around round art (the "Orbit" element) ----------

export function Ring({ size, stroke, value, children, onSeek }: { size: number; stroke: number; value: number; children?: ReactNode; onSeek?: (frac: number) => void }): ReactNode {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const seek = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!onSeek) return;
    const b = e.currentTarget.getBoundingClientRect();
    const a = Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2)) + Math.PI / 2;
    onSeek(((a + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI));
  };
  return (
    <div className="ring" style={{ width: size, height: size }}>
      {children}
      <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} onPointerDown={onSeek ? seek : undefined} className={onSeek ? 'seekable' : ''}>
        <defs>
          <linearGradient id={`rg${size}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ring-fill"
          stroke={`url(#rg${size})`}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.max(0, Math.min(1, value)))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
    </div>
  );
}

// ---------- seek bar ----------

export function SeekBar({ compact }: { compact?: boolean }): ReactNode {
  const s = usePlayer();
  const pos = usePosition();
  const [drag, setDrag] = useState<number | null>(null);
  const dur = s.duration || 0;
  const shown = drag ?? pos;
  const frac = dur ? Math.min(1, shown / dur) : 0;
  const buffered = useBuffered();
  const fromEvent = (e: React.PointerEvent<HTMLDivElement>): number => {
    const b = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * dur;
  };
  return (
    <div className={`seek ${compact ? 'compact' : ''}`}>
      <span className="time">{fmtTime(shown)}</span>
      <div
        className="seek-track"
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${fmtTime(shown)} of ${fmtTime(dur)}`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') player.seek(pos + 5);
          if (e.key === 'ArrowLeft') player.seek(pos - 5);
        }}
        onPointerDown={(e) => {
          if (!dur) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(fromEvent(e));
        }}
        onPointerMove={(e) => drag !== null && setDrag(fromEvent(e))}
        onPointerUp={(e) => {
          if (drag === null) return;
          player.seek(fromEvent(e));
          setDrag(null);
        }}
      >
        <div className="seek-buffer" style={{ width: `${dur ? Math.min(100, (buffered / dur) * 100) : 0}%` }} />
        <div className="seek-fill" style={{ width: `${frac * 100}%` }} />
        <div className="seek-thumb" style={{ left: `${frac * 100}%` }} />
      </div>
      <span className="time">{fmtTime(dur)}</span>
    </div>
  );
}

function useBuffered(): number {
  const [b, setB] = useState(0);
  useEffect(() => {
    const a = player.audio;
    const up = (): void => setB(a.buffered.length ? a.buffered.end(a.buffered.length - 1) : 0);
    a.addEventListener('progress', up);
    a.addEventListener('emptied', up);
    return () => {
      a.removeEventListener('progress', up);
      a.removeEventListener('emptied', up);
    };
  }, []);
  return b;
}

export function Transport({ big }: { big?: boolean }): ReactNode {
  const s = usePlayer();
  const sz = big ? 22 : 18;
  return (
    <div className={`transport ${big ? 'big' : ''}`}>
      <button className={`icon-btn ${s.shuffle ? 'on' : ''}`} aria-label="Shuffle" aria-pressed={s.shuffle} title="Shuffle" onClick={() => player.setShuffle(!s.shuffle)}>
        <Shuffle size={sz - 2} />
      </button>
      <button className="icon-btn" aria-label="Previous" title="Previous" onClick={() => player.prev()} disabled={!s.track}>
        <SkipBack size={sz} fill="currentColor" />
      </button>
      <button className={`play-btn ${s.loading ? 'loading' : ''}`} aria-label={s.isPlaying ? 'Pause' : 'Play'} onClick={() => player.toggle()} disabled={!s.track}>
        {s.isPlaying ? <Pause size={sz + 2} fill="currentColor" /> : <Play size={sz + 2} fill="currentColor" />}
      </button>
      <button className="icon-btn" aria-label="Next" title="Next" onClick={() => player.next()} disabled={!s.track}>
        <SkipForward size={sz} fill="currentColor" />
      </button>
      <button
        className={`icon-btn ${s.repeat !== 'off' ? 'on' : ''}`}
        aria-label={`Repeat: ${s.repeat}`}
        title={`Repeat: ${s.repeat}`}
        onClick={() => player.cycleRepeat()}
      >
        {s.repeat === 'one' ? <Repeat1 size={sz - 2} /> : <Repeat size={sz - 2} />}
      </button>
    </div>
  );
}

export function LikeButtons(): ReactNode {
  const s = usePlayer();
  if (!s.track) return null;
  return (
    <>
      <button
        className={`icon-btn ${s.likeStatus === 'DISLIKE' ? 'on' : ''}`}
        aria-label="Dislike"
        aria-pressed={s.likeStatus === 'DISLIKE'}
        title="Dislike"
        onClick={() => player.command({ type: 'dislike' })}
      >
        <ThumbsDown size={17} fill={s.likeStatus === 'DISLIKE' ? 'currentColor' : 'none'} />
      </button>
      <button
        className={`icon-btn like ${s.likeStatus === 'LIKE' ? 'on' : ''}`}
        aria-label="Like"
        aria-pressed={s.likeStatus === 'LIKE'}
        title="Like"
        onClick={() => player.command({ type: 'like' })}
      >
        <Heart size={18} fill={s.likeStatus === 'LIKE' ? 'currentColor' : 'none'} />
      </button>
    </>
  );
}

export function VolumeControl({ className = '' }: { className?: string }): ReactNode {
  const s = usePlayer();
  const v = s.muted ? 0 : s.volume;
  // The percentage shows on hover, while dragging, and briefly after a wheel or key change.
  const [dragging, setDragging] = useState(false);
  const [nudged, setNudged] = useState(false);
  const nudgeTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(nudgeTimer.current), []);
  const nudge = (): void => {
    setNudged(true);
    window.clearTimeout(nudgeTimer.current);
    nudgeTimer.current = window.setTimeout(() => setNudged(false), 900);
  };
  return (
    <div
      className={`volume ${dragging || nudged ? 'adjusting' : ''} ${className}`}
      onWheel={(e) => {
        player.setVolume(s.volume + (e.deltaY < 0 ? 0.05 : -0.05));
        nudge();
      }}
    >
      <button className="icon-btn" aria-label={s.muted ? 'Unmute' : 'Mute'} onClick={() => player.toggleMute()}>
        {v === 0 ? <VolumeX size={18} /> : v < 0.5 ? <Volume1 size={18} /> : <Volume2 size={18} />}
      </button>
      <span className="volume-slider" style={{ '--v': `${v * 100}%`, '--vf': v } as React.CSSProperties}>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={v}
          aria-label="Volume"
          aria-valuetext={`${Math.round(v * 100)}%`}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onKeyDown={nudge}
          onChange={(e) => player.setVolume(Number(e.target.value))}
        />
        <span className="volume-pct" aria-hidden>
          {Math.round(v * 100)}%
        </span>
      </span>
    </div>
  );
}

// ---------- floating pill player bar ----------

export function PlayerBar({ panel, setPanel, onFullscreen }: { panel: 'queue' | 'lyrics' | null; setPanel: (p: 'queue' | 'lyrics' | null) => void; onFullscreen: () => void }): ReactNode {
  const s = usePlayer();
  const pos = usePosition();
  const t = s.track;
  return (
    <footer className={`playerbar glass ${t ? '' : 'empty'}`}>
      <div className="pb-left">
        {t ? (
          <>
            <button className="pb-art" aria-label="Open now playing" onClick={() => router.go({ name: 'now' })}>
              <Ring size={58} stroke={3} value={s.duration ? pos / s.duration : 0}>
                <Art src={t.thumbnail} size={46} round className={s.isPlaying ? 'spin' : 'spin paused'} />
              </Ring>
            </button>
            <div className="pb-meta" onContextMenu={(e) => openMenu(e, trackMenu(t))}>
              <div className="pb-title" title={t.title}>
                {t.title}
              </div>
              <div className="pb-sub">
                <Artists t={t} />
              </div>
            </div>
            <LikeButtons />
          </>
        ) : (
          <div className="pb-meta dim">Nothing playing</div>
        )}
      </div>
      <div className="pb-center">
        <Transport />
        <SeekBar compact />
      </div>
      <div className="pb-right">
        {s.error && (
          <span className="pb-error" title={s.error}>
            <CircleAlert size={16} />
          </span>
        )}
        <button className={`icon-btn ${panel === 'lyrics' ? 'on' : ''}`} aria-label="Lyrics" title="Lyrics" aria-pressed={panel === 'lyrics'} onClick={() => setPanel(panel === 'lyrics' ? null : 'lyrics')}>
          <Mic2 size={18} />
        </button>
        <button className={`icon-btn ${panel === 'queue' ? 'on' : ''}`} aria-label="Up next" title="Up next" aria-pressed={panel === 'queue'} onClick={() => setPanel(panel === 'queue' ? null : 'queue')}>
          <ListMusic size={18} />
        </button>
        <button className="icon-btn" aria-label="Mini player" title="Mini player" onClick={() => void window.ytp.app.toggleMini().catch(() => undefined)}>
          <PictureInPicture2 size={18} />
        </button>
        <button className="icon-btn" aria-label="Now playing" title="Now playing" onClick={() => router.go({ name: 'now' })}>
          <Maximize2 size={17} />
        </button>
        <button className="icon-btn" aria-label="Full screen" title="Full screen (F11)" onClick={onFullscreen}>
          <Maximize size={17} />
        </button>
        <VolumeControl />
      </div>
    </footer>
  );
}

// ---------- side panel: Up next (drag to reorder) + Lyrics ----------

export function SidePanel({ tab, setTab, lyrics }: { tab: 'queue' | 'lyrics'; setTab: (t: 'queue' | 'lyrics' | null) => void; lyrics: ReactNode }): ReactNode {
  return (
    <aside className="sidepanel glass">
      <div className="sp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'queue'} className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>
          Up next
        </button>
        <button role="tab" aria-selected={tab === 'lyrics'} className={tab === 'lyrics' ? 'active' : ''} onClick={() => setTab('lyrics')}>
          Lyrics
        </button>
        <div className="sp-indicator" style={{ transform: `translateX(${tab === 'queue' ? 0 : 100}%)` }} />
        <button className="icon-btn sp-close" aria-label="Close panel" onClick={() => setTab(null)}>
          <X size={16} />
        </button>
      </div>
      <div className="sp-body">{tab === 'queue' ? <Queue /> : lyrics}</div>
    </aside>
  );
}

export function Queue(): ReactNode {
  const s = usePlayer();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [s.queueIndex]);
  if (!s.queue.length)
    return (
      <div className="center-fill empty">
        <ListMusic size={28} />
        <p className="dim">Your queue is empty</p>
      </div>
    );
  return (
    <div className="queue" role="list">
      {s.queue.map((t, i) => (
        <div
          key={`${t.videoId}-${i}`}
          ref={i === s.queueIndex ? activeRef : undefined}
          role="listitem"
          tabIndex={0}
          draggable
          className={`q-row ${i === s.queueIndex ? 'active' : ''} ${i < s.queueIndex ? 'past' : ''} ${over === i && dragFrom !== null ? (dragFrom < i ? 'drop-after' : 'drop-before') : ''} ${dragFrom === i ? 'dragging' : ''}`}
          onDoubleClick={() => player.jump(i)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') player.jump(i);
            if (e.key === 'Delete') player.removeAt(i);
            if (e.altKey && e.key === 'ArrowUp') (e.preventDefault(), player.move(i, i - 1));
            if (e.altKey && e.key === 'ArrowDown') (e.preventDefault(), player.move(i, i + 1));
          }}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: 'Play now', onClick: () => player.jump(i) },
              { label: 'Remove from queue', onClick: () => player.removeAt(i), danger: true },
              'sep',
              ...trackMenu(t)
            ])
          }
          onDragStart={(e) => {
            setDragFrom(i);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(i);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragFrom !== null) player.move(dragFrom, i);
            setDragFrom(null);
            setOver(null);
          }}
          onDragEnd={() => {
            setDragFrom(null);
            setOver(null);
          }}
        >
          <GripVertical size={14} className="q-grip" />
          <Art src={t.thumbnail} size={38} />
          <div className="q-main">
            <div className="track-title">{t.title}</div>
            <div className="track-sub">{t.artists.map((a) => a.name).join(', ')}</div>
          </div>
          <span className="q-dur">{t.durationSec ? fmtTime(t.durationSec) : ''}</span>
          <button className="icon-btn q-remove" aria-label="Remove" tabIndex={-1} onClick={() => player.removeAt(i)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
