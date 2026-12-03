import { useMemo, useState, type ReactNode } from 'react';
import type { PlaylistPage, Track } from '@shared/types';
import { cleanError, useAsync } from '../lib/hooks';
import { player } from '../player/PlayerService';
import { totalDuration } from '../lib/format';
import { Art, ErrorState, Loading, TrackList } from '../components/media';
import { AddToPlaylist, showModal } from '../ui/overlays';
import { toast } from '../ui/toast';
import { ListPlus, Play, Search, Shuffle } from '../components/icons';

export function Collection({ id, kind }: { id: string; kind: 'playlist' | 'album' }): ReactNode {
  const { data, error, loading, reload } = useAsync(() => (kind === 'album' ? window.ytp.music.album(id) : window.ytp.music.playlist(id)), [id, kind]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const tracks = useMemo(() => {
    const all = (data?.tracks ?? []).filter((t) => !removed.has(t.setVideoId ?? t.videoId));
    const f = filter.trim().toLowerCase();
    return f ? all.filter((t) => `${t.title} ${t.artists.map((a) => a.name).join(' ')} ${t.album?.name ?? ''}`.toLowerCase().includes(f)) : all;
  }, [data, removed, filter]);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const pid = kind === 'playlist' ? id : undefined;

  const remove = async (t: Track): Promise<void> => {
    try {
      await window.ytp.music.removeFromPlaylist(id, [t.videoId]);
      setRemoved((r) => new Set(r).add(t.setVideoId ?? t.videoId));
      toast(`Removed "${t.title}"`);
    } catch (e) {
      toast(`Couldn't remove: ${cleanError(e)}`, 'error');
    }
  };

  return (
    <div className="page">
      <Header page={data} count={tracks.length} />
      <div className="actions-row">
        <button className="btn primary" disabled={!tracks.length} onClick={() => player.playTracks(tracks, 0, { playlistId: pid })}>
          <Play size={16} fill="currentColor" /> Play
        </button>
        <button className="btn" disabled={!tracks.length} onClick={() => player.playTracks(tracks, 0, { shuffle: true, playlistId: pid })}>
          <Shuffle size={16} /> Shuffle
        </button>
        <button className="btn ghost" disabled={!tracks.length} onClick={() => showModal(<AddToPlaylist tracks={tracks} />)}>
          <ListPlus size={16} /> Save to playlist
        </button>
        {data.tracks.length > 15 && (
          <label className="filter">
            <Search size={14} />
            <input placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter tracks" />
          </label>
        )}
      </div>
      <TrackList tracks={tracks} playlistId={pid} showArt={kind !== 'album'} numbered={kind === 'album'} onRemove={data.editable ? (t) => void remove(t) : undefined} />
    </div>
  );
}

function Header({ page, count }: { page: PlaylistPage; count: number }): ReactNode {
  return (
    <div className="hero">
      <Art src={page.thumbnail} size={200} className="hero-art" />
      <div className="hero-meta">
        <span className="kind-pill">{page.kind}</span>
        <h1>{page.title}</h1>
        {page.subtitle && <p className="dim">{page.subtitle}</p>}
        {!/songs?/.test(page.subtitle ?? '') && (
          <p className="dim small">
            {count} songs · {totalDuration(page.tracks)}
          </p>
        )}
        {page.description && <p className="hero-desc">{page.description}</p>}
      </div>
    </div>
  );
}
