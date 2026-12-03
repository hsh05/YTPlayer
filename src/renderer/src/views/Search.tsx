import { useState, type ReactNode } from 'react';
import type { MediaItem } from '@shared/types';
import { useAsync } from '../lib/hooks';
import { player } from '../player/PlayerService';
import { Art, Card, ErrorState, Loading, TrackList } from '../components/media';
import { openItem, itemMenu } from '../components/actions';
import { openMenu } from '../ui/overlays';
import { Play } from '../components/icons';

const TABS = ['all', 'songs', 'videos', 'albums', 'artists', 'playlists'] as const;
type Tab = (typeof TABS)[number];

export function Search({ q }: { q: string }): ReactNode {
  const { data, error, loading, reload } = useAsync(() => window.ytp.music.search(q), [q]);
  const [tab, setTab] = useState<Tab>('all');
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading || !data) return <Loading />;
  const empty = !data.top && !data.songs.length && !data.albums.length && !data.artists.length && !data.playlists.length && !data.videos.length;
  const tracks = (items: MediaItem[]) => items.map((i) => i.track!).filter(Boolean);
  const grid = (items: MediaItem[]) => (
    <div className="card-grid">
      {items.map((it, i) => (
        <Card key={it.id + i} it={it} />
      ))}
    </div>
  );
  return (
    <div className="page">
      <h1 className="page-title small">
        Results for <span className="accent-text">“{q}”</span>
      </h1>
      <div className="chips" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`chip ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {empty && <div className="empty center-fill"><p className="dim">No results.</p></div>}
      {tab === 'all' && (
        <>
          <div className="search-top-row">
            {data.top && <TopResult it={data.top} />}
            {data.songs.length > 0 && (
              <section className="search-songs">
                <h2>Songs</h2>
                <TrackList tracks={tracks(data.songs).slice(0, 4)} />
              </section>
            )}
          </div>
          {data.artists.length > 0 && <Section title="Artists" items={data.artists} />}
          {data.albums.length > 0 && <Section title="Albums" items={data.albums} />}
          {data.playlists.length > 0 && <Section title="Playlists" items={data.playlists} />}
          {data.videos.length > 0 && <Section title="Videos" items={data.videos} />}
        </>
      )}
      {(tab === 'songs' || tab === 'videos') && <TrackList tracks={tracks(data[tab])} />}
      {(tab === 'albums' || tab === 'artists' || tab === 'playlists') && grid(data[tab])}
    </div>
  );
}

function Section({ title, items }: { title: string; items: MediaItem[] }): ReactNode {
  return (
    <section className="shelf">
      <h2>{title}</h2>
      <div className="card-row">
        {items.map((it, i) => (
          <Card key={it.id + i} it={it} />
        ))}
      </div>
    </section>
  );
}

function TopResult({ it }: { it: MediaItem }): ReactNode {
  return (
    <section className="top-result glass" tabIndex={0} role="button" onClick={() => openItem(it)} onKeyDown={(e) => e.key === 'Enter' && openItem(it)} onContextMenu={(e) => openMenu(e, itemMenu(it))}>
      <h2>Top result</h2>
      <Art src={it.thumbnail} size={112} round={it.kind === 'artist'} />
      <div className="top-title">{it.title}</div>
      <div className="dim">
        <span className="kind-pill">{it.kind}</span> {it.subtitle}
      </div>
      {it.track && (
        <button
          className="card-play show"
          aria-label="Play"
          onClick={(e) => {
            e.stopPropagation();
            void player.playRadio(it.track!);
          }}
        >
          <Play size={20} fill="currentColor" />
        </button>
      )}
    </section>
  );
}
