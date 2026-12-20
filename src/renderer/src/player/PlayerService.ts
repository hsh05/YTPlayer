// PlayerService: the one interface every feature uses for "what's playing".
// Implementation: an <audio> element fed with deciphered stream URLs from the main process.
import type { LikeStatus, PersistedQueue, PlayerCommand, PlayerState, RepeatMode, StreamInfo, Track } from '@shared/types';
import { toast } from '../ui/toast';

export interface PlayerSnapshot extends PlayerState {
  queue: Track[];
  loading: boolean;
  error?: string;
}

type Listener = (s: PlayerSnapshot) => void;

const shuffleArr = <T,>(a: T[]): T[] => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};

export class PlayerService {
  readonly audio = new Audio();
  private queue: Track[] = [];
  private original: Track[] | null = null;
  private index = -1;
  private shuffle = false;
  private repeat: RepeatMode = 'off';
  private volume = 0.8;
  private muted = false;
  private likeStatus: LikeStatus = 'INDIFFERENT';
  private loading = false;
  private error: string | undefined;
  private stream: StreamInfo | null = null;
  private pendingStart: number | null = null;
  private retries = 0;
  private loadToken = 0;
  /** The track the <audio> element holds. Callers often move `index` before calling load(), so
   *  comparing indexes can't tell a new song from a reload of the same one. */
  private loadedTrack: Track | null = null;
  private prefetched = new Map<string, StreamInfo>();
  private reported = new Set<string>();
  private watchTimeSent = false;
  private listeners = new Set<Listener>();
  private snapshot: PlayerSnapshot;
  private lastPublish = 0;
  private radioFetching = false;
  private sourcePlaylist: string | undefined;

  constructor() {
    this.audio.preload = 'auto';
    this.snapshot = this.build();
    const a = this.audio;
    a.addEventListener('play', () => this.changed(true));
    a.addEventListener('pause', () => this.changed(true));
    a.addEventListener('playing', () => this.onPlaying());
    a.addEventListener('waiting', () => this.changed());
    a.addEventListener('durationchange', () => this.changed(true));
    a.addEventListener('timeupdate', () => this.onTime());
    a.addEventListener('ended', () => this.onEnded());
    a.addEventListener('error', () => void this.onError());
    a.addEventListener('volumechange', () => this.changed());
    this.setupMediaSession();
    window.ytp.player.onCommand((c) => this.command(c));
    window.addEventListener('beforeunload', () => this.persist());
    setInterval(() => this.persist(), 10_000);
  }

  // ---------- subscription ----------

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getSnapshot = (): PlayerSnapshot => this.snapshot;

  private build(): PlayerSnapshot {
    const track = this.queue[this.index] ?? null;
    const duration = Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : (track?.durationSec ?? 0);
    return {
      track: track ? { ...track, likeStatus: this.likeStatus } : null,
      isPlaying: !this.audio.paused && !this.audio.ended,
      position: this.pendingStart ?? this.audio.currentTime ?? 0,
      duration,
      volume: this.volume,
      muted: this.muted,
      shuffle: this.shuffle,
      repeat: this.repeat,
      likeStatus: this.likeStatus,
      queueLength: this.queue.length,
      queueIndex: this.index,
      at: Date.now(),
      queue: this.queue,
      loading: this.loading,
      error: this.error
    };
  }

  private changed(important = false): void {
    this.snapshot = this.build();
    for (const l of this.listeners) l(this.snapshot);
    this.publish(important, this.snapshot);
  }

  /** Mirror state to the main process (tray, Discord, scrobblers, mini player). Position-only
   *  updates are sent once a second: everyone there extrapolates from `at`. */
  private publish(important: boolean, snap?: PlayerSnapshot): void {
    const now = Date.now();
    if (!important && now - this.lastPublish < 1000) return;
    this.lastPublish = now;
    const { queue: _q, loading: _l, error: _e, ...state } = snap ?? this.build();
    window.ytp.player.publish(state);
    this.updatePositionState();
  }

  // ---------- queue ops ----------

  /** Replace the queue and start playing at `start`. */
  playTracks(tracks: Track[], start = 0, opts: { shuffle?: boolean; playlistId?: string } = {}): void {
    if (!tracks.length) return;
    this.sourcePlaylist = opts.playlistId;
    this.original = null;
    this.queue = [...tracks];
    this.index = Math.max(0, Math.min(start, tracks.length - 1));
    this.shuffle = false;
    if (opts.shuffle) {
      this.index = Math.floor(Math.random() * tracks.length);
      this.setShuffle(true);
    }
    void this.load(this.index, true);
  }

  /** Start a radio from a single track (YouTube Music's "start radio"). */
  async playRadio(track: Track): Promise<void> {
    this.playTracks([track], 0);
    try {
      const more = await window.ytp.music.upNext(track.videoId);
      const rest = more.filter((t) => t.videoId !== track.videoId);
      if (this.queue[0]?.videoId === track.videoId) {
        this.queue = [this.queue[0], ...rest];
        this.changed(true);
      }
    } catch {
      /* radio is best-effort */
    }
  }

  playNext(tracks: Track[]): void {
    if (!this.queue.length) return this.playTracks(tracks);
    this.queue.splice(this.index + 1, 0, ...tracks);
    this.original?.push(...tracks);
    this.changed(true);
    toast(tracks.length === 1 ? `"${tracks[0].title}" plays next` : `${tracks.length} songs play next`);
  }

  enqueue(tracks: Track[]): void {
    if (!this.queue.length) return this.playTracks(tracks);
    this.queue.push(...tracks);
    this.original?.push(...tracks);
    this.changed(true);
    toast(tracks.length === 1 ? `Added "${tracks[0].title}" to queue` : `Added ${tracks.length} songs to queue`);
  }

  removeAt(i: number): void {
    if (i < 0 || i >= this.queue.length) return;
    const [removed] = this.queue.splice(i, 1);
    if (this.original) this.original = this.original.filter((t) => t !== removed);
    if (i < this.index) this.index--;
    else if (i === this.index) {
      if (!this.queue.length) return this.clear();
      this.index = Math.min(this.index, this.queue.length - 1);
      void this.load(this.index, !this.audio.paused);
      return;
    }
    this.changed(true);
  }

  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.queue.length || to >= this.queue.length) return;
    const [t] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, t);
    if (this.index === from) this.index = to;
    else if (from < this.index && to >= this.index) this.index--;
    else if (from > this.index && to <= this.index) this.index++;
    this.changed(true);
  }

  jump(i: number): void {
    if (i >= 0 && i < this.queue.length) void this.load(i, true);
  }

  clear(): void {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.queue = [];
    this.original = null;
    this.index = -1;
    this.stream = null;
    this.loadedTrack = null;
    this.changed(true);
    this.persist();
  }

  // ---------- transport ----------

  command(c: PlayerCommand): void {
    switch (c.type) {
      case 'toggle':
        return this.toggle();
      case 'play':
        return void this.play();
      case 'pause':
        return this.audio.pause();
      case 'next':
        return this.next();
      case 'prev':
        return this.prev();
      case 'seek':
        return this.seek(c.position);
      case 'volume':
        return this.setVolume(c.volume);
      case 'volumeStep':
        return this.setVolume(this.volume + c.delta);
      case 'like':
        return void this.rate(this.likeStatus === 'LIKE' ? 'INDIFFERENT' : 'LIKE');
      case 'dislike':
        return void this.rate(this.likeStatus === 'DISLIKE' ? 'INDIFFERENT' : 'DISLIKE');
      case 'shuffle':
        return this.setShuffle(!this.shuffle);
      case 'repeat':
        return this.cycleRepeat();
    }
  }

  toggle(): void {
    if (this.audio.paused) void this.play();
    else this.audio.pause();
  }

  async play(): Promise<void> {
    if (this.index < 0) return;
    if (!this.audio.src || (this.stream && Date.now() > this.stream.expiresAt - 60_000)) {
      // Lazily resolve (restored queue) or refresh an expired URL, keeping position.
      await this.load(this.index, true, this.pendingStart ?? this.audio.currentTime);
      return;
    }
    try {
      await this.audio.play();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') void this.onError();
    }
  }

  next(auto = false): void {
    if (!this.queue.length) return;
    if (auto && this.repeat === 'one') {
      this.audio.currentTime = 0;
      void this.audio.play();
      return;
    }
    if (this.index < this.queue.length - 1) void this.load(this.index + 1, true);
    else if (this.repeat === 'all') void this.load(0, true);
    else if (auto) this.changed(true);
    else void this.load(this.index, false, 0);
  }

  prev(): void {
    if (this.audio.currentTime > 3 || this.index <= 0) {
      this.seek(0);
      return;
    }
    void this.load(this.index - 1, true);
  }

  seek(sec: number): void {
    if (!Number.isFinite(sec)) return;
    if (!this.audio.src) {
      this.pendingStart = Math.max(0, sec);
      this.changed(true);
      return;
    }
    this.audio.currentTime = Math.max(0, Math.min(sec, (this.audio.duration || sec) - 0.25));
    this.changed(true);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume > 0) this.muted = false;
    this.applyVolume();
    void window.ytp.settings.set({ volume: this.volume });
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.applyVolume();
  }

  private applyVolume(): void {
    // Perceptual curve + YouTube's loudness normalization (attenuate loud masters to ~-14 LUFS like the web player).
    const norm = this.stream?.loudnessDb && this.stream.loudnessDb > 0 ? Math.pow(10, -this.stream.loudnessDb / 20) : 1;
    this.audio.volume = this.muted ? 0 : Math.min(1, this.volume * this.volume * norm);
    this.changed(true);
  }

  setShuffle(on: boolean): void {
    if (on === this.shuffle) return;
    const current = this.queue[this.index];
    if (on) {
      this.original = [...this.queue];
      const rest = this.queue.filter((_, i) => i !== this.index);
      this.queue = current ? [current, ...shuffleArr(rest)] : shuffleArr(rest);
      this.index = current ? 0 : -1;
    } else if (this.original) {
      // Keep songs added while shuffled.
      const extra = this.queue.filter((t) => !this.original!.includes(t));
      this.queue = [...this.original, ...extra];
      this.index = current ? this.queue.indexOf(current) : -1;
      this.original = null;
    }
    this.shuffle = on;
    this.changed(true);
  }

  cycleRepeat(): void {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this.changed(true);
  }

  async rate(status: LikeStatus): Promise<void> {
    const t = this.queue[this.index];
    if (!t) return;
    const prev = this.likeStatus;
    this.likeStatus = status;
    this.changed(true);
    try {
      await window.ytp.music.rate(t.videoId, status);
      toast(status === 'LIKE' ? 'Added to Liked music' : status === 'DISLIKE' ? 'Disliked' : 'Rating removed');
    } catch (e) {
      this.likeStatus = prev;
      this.changed(true);
      toast(`Couldn't update rating: ${(e as Error).message}`, 'error');
    }
  }

  // ---------- loading ----------

  private async load(i: number, autoplay: boolean, startAt = 0): Promise<void> {
    const track = this.queue[i];
    if (!track) return;
    const token = ++this.loadToken;
    const trackChanged = this.loadedTrack !== track || !this.audio.src;
    this.loadedTrack = track;
    this.index = i;
    this.loading = true;
    this.error = undefined;
    this.pendingStart = startAt || null;
    if (trackChanged) {
      this.retries = 0;
      this.watchTimeSent = false;
      this.likeStatus = track.likeStatus ?? 'INDIFFERENT';
      this.updateMetadata(track);
    }
    this.audio.pause();
    this.changed(true);
    try {
      const cached = this.prefetched.get(track.videoId);
      this.prefetched.delete(track.videoId);
      const stream = cached && Date.now() < cached.expiresAt - 120_000 ? cached : await window.ytp.player.resolve(track.videoId, this.retries > 0);
      if (token !== this.loadToken) return;
      this.stream = stream;
      if (!track.durationSec && stream.durationSec) track.durationSec = stream.durationSec;
      this.audio.src = stream.url;
      this.applyVolume();
      if (startAt > 0) this.audio.currentTime = startAt;
      if (autoplay) await this.audio.play().catch((e) => {
        if (e.name !== 'AbortError') throw e;
      });
      this.pendingStart = null;
      if (trackChanged) {
        window.ytp.music
          .likeStatus(track.videoId)
          .then((s) => {
            if (token === this.loadToken) {
              this.likeStatus = s;
              this.changed(true);
            }
          })
          .catch(() => undefined);
        // Fill in metadata for tracks restored by id only.
        if (!track.thumbnail || !track.artists?.length) {
          window.ytp.player.trackMeta(track.videoId).then((m) => {
            Object.assign(track, { ...m, ...Object.fromEntries(Object.entries(track).filter(([, v]) => v)) });
            this.updateMetadata(track);
            this.changed(true);
          }).catch(() => undefined);
        }
      }
    } catch (e) {
      if (token !== this.loadToken) return;
      const msg = (e as Error).message ?? String(e);
      this.error = msg.includes('SESSION_EXPIRED') ? 'Your session expired. Sign in again.' : msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      toast(`Can't play "${track.title}": ${this.error}`, 'error');
      if (autoplay && i < this.queue.length - 1 && !msg.includes('SESSION_EXPIRED')) setTimeout(() => token === this.loadToken && this.next(), 1500);
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
        this.changed(true);
        this.persist();
      }
    }
  }

  private async onError(): Promise<void> {
    const track = this.queue[this.index];
    if (!track || !this.audio.src) return;
    // Most errors are an expired/403 URL: re-resolve with a fresh token and resume where we were.
    if (this.retries < 2) {
      this.retries++;
      const pos = this.audio.currentTime;
      this.prefetched.delete(track.videoId);
      window.ytp.app.logError(`audio error on ${track.videoId} (code ${this.audio.error?.code}); retry ${this.retries}`);
      await this.load(this.index, true, pos);
      return;
    }
    this.error = 'Playback failed';
    toast(`Playback failed for "${track.title}"`, 'error');
    this.changed(true);
    if (this.index < this.queue.length - 1) this.next();
  }

  private onPlaying(): void {
    this.loading = false;
    const t = this.queue[this.index];
    if (t && !this.reported.has(t.videoId + this.index)) {
      this.reported.add(t.videoId + this.index);
      void window.ytp.player.reportPlayback(t.videoId);
    }
    this.changed(true);
  }

  private onTime(): void {
    const a = this.audio;
    const t = this.queue[this.index];
    if (t && !this.watchTimeSent && a.currentTime > 30) {
      this.watchTimeSent = true;
      void window.ytp.player.reportWatchTime(t.videoId, a.currentTime);
    }
    // Prefetch the next stream ~20 s before the end for gapless-ish transitions.
    const next = this.queue[this.index + 1];
    if (next && a.duration - a.currentTime < 20 && !this.prefetched.has(next.videoId)) {
      this.prefetched.set(next.videoId, { url: '', mimeType: '', bitrate: 0, durationSec: 0, expiresAt: 0 });
      window.ytp.player.resolve(next.videoId).then((s) => this.prefetched.set(next.videoId, s)).catch(() => this.prefetched.delete(next.videoId));
    }
    // Auto-extend the queue with radio when we're near its end (YouTube Music's autoplay).
    if (!next && this.repeat === 'off' && t && a.duration - a.currentTime < 30 && !this.radioFetching) void this.extendWithRadio(t);
    // Only the position moved: don't re-render every subscriber (usePosition has its own clock).
    this.publish(false);
  }

  private async extendWithRadio(seed: Track): Promise<void> {
    this.radioFetching = true;
    try {
      const more = await window.ytp.music.upNext(seed.videoId, this.sourcePlaylist);
      const have = new Set(this.queue.map((q) => q.videoId));
      const add = more.filter((m) => !have.has(m.videoId)).slice(0, 25);
      if (add.length) {
        this.queue.push(...add);
        this.original?.push(...add);
        this.changed(true);
      }
    } catch {
      /* ignore */
    } finally {
      setTimeout(() => (this.radioFetching = false), 30_000);
    }
  }

  private onEnded(): void {
    this.next(true);
  }

  // ---------- media session (Windows SMTC + hardware media keys) ----------

  private setupMediaSession(): void {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const h = (a: MediaSessionAction, fn: MediaSessionActionHandler): void => {
      try {
        ms.setActionHandler(a, fn);
      } catch {
        /* unsupported action */
      }
    };
    h('play', () => void this.play());
    h('pause', () => this.audio.pause());
    h('previoustrack', () => this.prev());
    h('nexttrack', () => this.next());
    h('seekto', (d) => d.seekTime !== undefined && this.seek(d.seekTime));
    h('seekbackward', (d) => this.seek(this.audio.currentTime - (d.seekOffset ?? 10)));
    h('seekforward', (d) => this.seek(this.audio.currentTime + (d.seekOffset ?? 10)));
    h('stop', () => this.audio.pause());
  }

  private updateMetadata(t: Track): void {
    if (!navigator.mediaSession) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artists.map((a) => a.name).join(', '),
      album: t.album?.name ?? '',
      artwork: t.thumbnail ? [{ src: t.thumbnail, sizes: '544x544', type: 'image/jpeg' }] : []
    });
  }

  private updatePositionState(): void {
    const a = this.audio;
    if (!navigator.mediaSession?.setPositionState || !Number.isFinite(a.duration) || a.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate || 1 });
    } catch {
      /* ignore */
    }
  }

  // ---------- persistence ----------

  private persist(): void {
    if (!this.queue.length) return;
    const strip = (t: Track): Track => ({ ...t, likeStatus: undefined });
    const q: PersistedQueue = {
      tracks: this.queue.map(strip),
      index: this.index,
      position: this.pendingStart ?? this.audio.currentTime ?? 0,
      shuffle: this.shuffle,
      repeat: this.repeat,
      original: this.original?.map(strip)
    };
    window.ytp.player.saveQueue(q);
  }

  async restore(): Promise<void> {
    const [q, settings] = await Promise.all([window.ytp.player.loadQueue(), window.ytp.settings.get()]);
    this.volume = settings.volume;
    this.applyVolume();
    if (!q?.tracks?.length) return;
    this.queue = q.tracks;
    this.original = q.original ?? null;
    this.index = Math.min(Math.max(0, q.index), q.tracks.length - 1);
    this.shuffle = q.shuffle;
    this.repeat = q.repeat;
    this.pendingStart = q.position || null;
    const t = this.queue[this.index];
    if (t) this.updateMetadata(t);
    this.changed(true);
  }
}

export const player = new PlayerService();
