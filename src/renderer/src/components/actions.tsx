import { Disc3, Heart, HeartOff, ListEnd, ListPlus, ListStart, Radio, Trash2, User, Copy } from 'lucide-react';
import type { MediaItem, Track } from '@shared/types';
import { player } from '../player/PlayerService';
import { router } from '../lib/router';
import { AddToPlaylist, showModal, type MenuItem } from '../ui/overlays';
import { toast } from '../ui/toast';
import { cleanError } from '../lib/hooks';

export function trackMenu(t: Track, opts: { onRemove?: () => void } = {}): (MenuItem | 'sep')[] {
  const items: (MenuItem | 'sep')[] = [
    { label: 'Play next', icon: <ListStart size={16} />, onClick: () => player.playNext([t]) },
    { label: 'Add to queue', icon: <ListEnd size={16} />, onClick: () => player.enqueue([t]) },
    { label: 'Start radio', icon: <Radio size={16} />, onClick: () => void player.playRadio(t) },
    'sep',
    { label: 'Add to playlist…', icon: <ListPlus size={16} />, onClick: () => showModal(<AddToPlaylist tracks={[t]} />) },
    { label: 'Like', icon: <Heart size={16} />, onClick: () => void rateTrack(t, 'LIKE') },
    { label: 'Remove like', icon: <HeartOff size={16} />, onClick: () => void rateTrack(t, 'INDIFFERENT') }
  ];
  const artist = t.artists.find((a) => a.id);
  if (artist || t.album?.id) items.push('sep');
  if (artist) items.push({ label: `Go to ${artist.name}`, icon: <User size={16} />, onClick: () => router.go({ name: 'artist', id: artist.id! }) });
  if (t.album?.id) items.push({ label: 'Go to album', icon: <Disc3 size={16} />, onClick: () => router.go({ name: 'album', id: t.album!.id! }) });
  items.push('sep', {
    label: 'Copy link',
    icon: <Copy size={16} />,
    onClick: () => void navigator.clipboard.writeText(`https://music.youtube.com/watch?v=${t.videoId}`).then(() => toast('Link copied'))
  });
  if (opts.onRemove) items.push({ label: 'Remove from playlist', icon: <Trash2 size={16} />, danger: true, onClick: opts.onRemove });
  return items;
}

async function rateTrack(t: Track, s: 'LIKE' | 'INDIFFERENT'): Promise<void> {
  const cur = player.getSnapshot().track;
  if (cur?.videoId === t.videoId) return player.rate(s);
  try {
    await window.ytp.music.rate(t.videoId, s);
    toast(s === 'LIKE' ? 'Added to Liked music' : 'Removed from Liked music');
  } catch (e) {
    toast(`Couldn't update rating: ${cleanError(e)}`, 'error');
  }
}

/** Opens or plays a card depending on its kind. */
export function openItem(it: MediaItem): void {
  switch (it.kind) {
    case 'song':
    case 'video':
      if (it.track) void player.playRadio(it.track);
      return;
    case 'album':
    case 'single':
      return router.go({ name: 'album', id: it.id });
    case 'artist':
      return router.go({ name: 'artist', id: it.id });
    case 'playlist':
      return router.go({ name: 'playlist', id: it.id });
  }
}

export async function playCollection(it: MediaItem, shuffle = false): Promise<void> {
  try {
    const page = it.kind === 'playlist' ? await window.ytp.music.playlist(it.id) : await window.ytp.music.album(it.id);
    player.playTracks(page.tracks, 0, { shuffle, playlistId: it.kind === 'playlist' ? it.id : undefined });
  } catch (e) {
    toast(`Couldn't load: ${cleanError(e)}`, 'error');
  }
}

export function itemMenu(it: MediaItem): (MenuItem | 'sep')[] {
  if (it.track) return trackMenu(it.track);
  if (it.kind === 'artist') return [{ label: 'Open artist', icon: <User size={16} />, onClick: () => openItem(it) }];
  return [
    { label: 'Play', icon: <ListStart size={16} />, onClick: () => void playCollection(it) },
    { label: 'Shuffle', icon: <Radio size={16} />, onClick: () => void playCollection(it, true) },
    { label: 'Open', icon: <Disc3 size={16} />, onClick: () => openItem(it) }
  ];
}
