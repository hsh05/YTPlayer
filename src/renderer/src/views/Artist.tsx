import type { ReactNode } from 'react';
import { useAsync } from '../lib/hooks';
import { player } from '../player/PlayerService';
import { Art, ErrorState, Loading, Shelf, TrackList } from '../components/media';
import { Play, Shuffle } from '../components/icons';

export function Artist({ id }: { id: string }): ReactNode {
  const { data, error, loading, reload } = useAsync(() => window.ytp.music.artist(id), [id]);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  return (
    <div className="page">
      <div className="hero artist-hero">
        <Art src={data.thumbnail} size={200} round className="hero-art" />
        <div className="hero-meta">
          <span className="kind-pill">Artist</span>
          <h1>{data.name}</h1>
          {data.description && <p className="hero-desc clamp">{data.description}</p>}
          <div className="actions-row">
            <button className="btn primary" disabled={!data.topSongs.length} onClick={() => player.playTracks(data.topSongs)}>
              <Play size={16} fill="currentColor" /> Play
            </button>
            <button className="btn" disabled={!data.topSongs.length} onClick={() => player.playTracks(data.topSongs, 0, { shuffle: true })}>
              <Shuffle size={16} /> Shuffle
            </button>
          </div>
        </div>
      </div>
      {data.topSongs.length > 0 && (
        <section className="shelf">
          <h2>Top songs</h2>
          <TrackList tracks={data.topSongs} />
        </section>
      )}
      {data.shelves.map((s, i) => (
        <Shelf key={s.title + i} shelf={s} />
      ))}
    </div>
  );
}
