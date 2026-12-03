// Main-process side of PlayerService. The renderer's audio engine publishes state here; every
// integration (Discord, scrobblers, tray, mini player, thumbnail toolbar) subscribes to this hub
// and sends commands back through it. Integrations never talk to the renderer directly.
import { BrowserWindow, webContents } from 'electron';
import { EventEmitter } from 'node:events';
import type { PlayerCommand, PlayerState } from '@shared/types';

export const emptyState: PlayerState = {
  track: null,
  isPlaying: false,
  position: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  likeStatus: 'INDIFFERENT',
  queueLength: 0,
  queueIndex: -1,
  at: Date.now()
};

class PlayerHub extends EventEmitter {
  state: PlayerState = emptyState;
  private target: (() => BrowserWindow | null) | null = null;

  /** The window that owns the <audio> element. */
  setEngine(get: () => BrowserWindow | null): void {
    this.target = get;
  }

  publish(next: PlayerState): void {
    const prev = this.state;
    this.state = next;
    const trackChanged = prev.track?.videoId !== next.track?.videoId;
    this.emit('state', next, prev);
    if (trackChanged) this.emit('track', next.track, prev.track);
    if (prev.isPlaying !== next.isPlaying) this.emit('playing', next.isPlaying);
    // Mirror to every other renderer (mini player etc.).
    const engine = this.target?.()?.webContents;
    for (const wc of webContents.getAllWebContents()) {
      if (wc !== engine && !wc.isDestroyed() && wc.getType() === 'window') wc.send('player:state', next);
    }
  }

  /** Extrapolated position (state arrives ~4x/s). */
  position(): number {
    const s = this.state;
    return s.isPlaying ? Math.min(s.duration || Infinity, s.position + (Date.now() - s.at) / 1000) : s.position;
  }

  command(cmd: PlayerCommand): void {
    const w = this.target?.();
    if (w && !w.isDestroyed()) w.webContents.send('player:command', cmd);
  }
}

export const hub = new PlayerHub();
