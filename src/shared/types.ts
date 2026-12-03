// Types shared by main, preload and renderer.

export interface Thumb {
  url: string;
  width?: number;
  height?: number;
}

export interface ArtistRef {
  id?: string;
  name: string;
}

export interface Track {
  videoId: string;
  title: string;
  artists: ArtistRef[];
  album?: { id?: string; name: string };
  durationSec?: number;
  thumbnail?: string;
  /** Present on playlist rows; needed to remove/move items. */
  setVideoId?: string;
  explicit?: boolean;
  likeStatus?: LikeStatus;
}

export type LikeStatus = 'LIKE' | 'DISLIKE' | 'INDIFFERENT';

export type ItemKind = 'song' | 'video' | 'album' | 'single' | 'artist' | 'playlist' | 'unknown';

/** Generic card used in shelves, search results and library grids. */
export interface MediaItem {
  kind: ItemKind;
  id: string;
  title: string;
  subtitle?: string;
  thumbnail?: string;
  /** For songs/videos, so they can be played straight from a card. */
  track?: Track;
}

export interface Shelf {
  title: string;
  items: MediaItem[];
}

export interface HomeFeed {
  shelves: Shelf[];
}

export interface SearchResults {
  query: string;
  top?: MediaItem;
  songs: MediaItem[];
  videos: MediaItem[];
  albums: MediaItem[];
  artists: MediaItem[];
  playlists: MediaItem[];
}

export interface PlaylistPage {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  thumbnail?: string;
  tracks: Track[];
  editable: boolean;
  /** Album pages reuse this shape. */
  kind: 'playlist' | 'album';
}

export interface ArtistPage {
  id: string;
  name: string;
  description?: string;
  thumbnail?: string;
  topSongs: Track[];
  shelves: Shelf[];
}

export interface LibraryPage {
  playlists: MediaItem[];
}

export interface AccountChoice {
  name: string;
  handle?: string;
  thumbnail?: string;
  /** Google account slot (authuser=N). */
  accountIndex: number;
  /** Brand account page id, if any. */
  pageId?: string;
  selected: boolean;
}

export interface AuthState {
  signedIn: boolean;
  account?: AccountChoice;
  /** Set when a previously valid session stopped working. */
  expired?: boolean;
}

export interface StreamInfo {
  url: string;
  mimeType: string;
  bitrate: number;
  durationSec: number;
  /** epoch ms when the URL stops working. */
  expiresAt: number;
  loudnessDb?: number;
}

export type RepeatMode = 'off' | 'all' | 'one';

/** The single source of truth for "what's playing", shared by every feature (Discord, scrobblers, tray, SMTC, mini player). */
export interface PlayerState {
  track: Track | null;
  isPlaying: boolean;
  /** seconds */
  position: number;
  /** seconds */
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  likeStatus: LikeStatus;
  queueLength: number;
  queueIndex: number;
  /** ms timestamp when this state was captured, so consumers can extrapolate position. */
  at: number;
}

export type PlayerCommand =
  | { type: 'toggle' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; position: number }
  | { type: 'volume'; volume: number }
  | { type: 'volumeStep'; delta: number }
  | { type: 'like' }
  | { type: 'dislike' }
  | { type: 'shuffle' }
  | { type: 'repeat' };

export interface PersistedQueue {
  tracks: Track[];
  index: number;
  position: number;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Original order when shuffle is on. */
  original?: Track[];
}

export interface LyricLine {
  /** seconds; undefined for unsynced lyrics */
  time?: number;
  text: string;
}

export interface Lyrics {
  source: 'lrclib' | 'youtube';
  synced: boolean;
  lines: LyricLine[];
}

export interface ThemeManifest {
  id: string;
  name: string;
  author?: string;
  /** CSS variable overrides, e.g. { "--accent": "#7c5cff" } */
  variables: Record<string, string>;
  /** When true, --accent is derived from the current album art. */
  dynamic?: boolean;
  /** Optional extra stylesheet file next to the manifest. */
  css?: string;
}

export interface ThemeInfo extends ThemeManifest {
  builtIn: boolean;
  /** Resolved extra CSS text. */
  cssText?: string;
}

export type HotkeyAction =
  | 'playPause'
  | 'next'
  | 'prev'
  | 'like'
  | 'volumeUp'
  | 'volumeDown'
  | 'toggleMini'
  | 'showApp';

/** ok = registered; failed = taken by another app; duplicate = bound twice here; invalid = bad or media key. */
export type HotkeyStatus = 'ok' | 'failed' | 'disabled' | 'duplicate' | 'invalid';

export interface HotkeyBinding {
  accelerator: string;
  enabled: boolean;
}

export interface Settings {
  closeToTray: boolean;
  startWithWindows: boolean;
  startMinimized: boolean;
  zoom: number;
  theme: string;
  volume: number;
  audioQuality: 'best' | 'balanced' | 'low';
  window: { width: number; height: number; x?: number; y?: number; maximized: boolean };
  mini: { x?: number; y?: number };
  discord: { enabled: boolean; hideWhenPaused: boolean; showButton: boolean };
  hotkeys: { enabled: boolean; bindings: Record<HotkeyAction, HotkeyBinding> };
  listenbrainz: { enabled: boolean; username?: string };
  lastfm: { enabled: boolean; apiKey?: string; username?: string };
  updates: { autoCheck: boolean };
  lyrics: { offsets: Record<string, number> };
  account: { accountIndex: number; pageId?: string };
}

export interface ScrobblerStatus {
  listenbrainz: { connected: boolean; username?: string; enabled: boolean; queued: number; error?: string };
  lastfm: { configured: boolean; connected: boolean; username?: string; enabled: boolean; queued: number; error?: string };
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'dev';
  version?: string;
  progress?: number;
  notes?: string;
  error?: string;
}

export interface AppInfo {
  version: string;
  logsPath: string;
  themesPath: string;
  isDev: boolean;
}
