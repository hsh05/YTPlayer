// The typed bridge exposed to renderers as `window.ytp`. Preload implements it with IPC;
// main registers a handler for every `invoke` channel listed in `channels`.
import type {
  AccountChoice,
  AppInfo,
  ArtistPage,
  AuthState,
  HomeFeed,
  HotkeyAction,
  HotkeyStatus,
  LibraryPage,
  LikeStatus,
  Lyrics,
  MediaItem,
  PersistedQueue,
  PlayerCommand,
  PlayerState,
  PlaylistPage,
  ScrobblerStatus,
  SearchResults,
  Settings,
  StreamInfo,
  ThemeInfo,
  Track,
  UpdateStatus
} from './types';

export type Unsubscribe = () => void;

export interface YtpApi {
  auth: {
    state(): Promise<AuthState>;
    /** 'blocked' = Google refused the in-app sign-in window. */
    signIn(): Promise<'ok' | 'cancelled' | 'blocked'>;
    /** Sign in with request headers / cookies copied from the user's own browser. */
    importSession(text: string): Promise<boolean>;
    signOut(): Promise<void>;
    accounts(): Promise<AccountChoice[]>;
    selectAccount(a: Pick<AccountChoice, 'accountIndex' | 'pageId'>): Promise<void>;
    onChanged(cb: (s: AuthState) => void): Unsubscribe;
  };
  music: {
    home(): Promise<HomeFeed>;
    search(q: string): Promise<SearchResults>;
    suggestions(q: string): Promise<string[]>;
    library(): Promise<LibraryPage>;
    playlist(id: string): Promise<PlaylistPage>;
    album(id: string): Promise<PlaylistPage>;
    artist(id: string): Promise<ArtistPage>;
    upNext(videoId: string, playlistId?: string): Promise<Track[]>;
    editablePlaylists(): Promise<MediaItem[]>;
    likeStatus(videoId: string): Promise<LikeStatus>;
    rate(videoId: string, status: LikeStatus): Promise<void>;
    addToPlaylist(playlistId: string, videoIds: string[]): Promise<void>;
    removeFromPlaylist(playlistId: string, videoIds: string[]): Promise<void>;
    createPlaylist(title: string, videoIds: string[]): Promise<string>;
  };
  player: {
    resolve(videoId: string, fresh?: boolean): Promise<StreamInfo>;
    trackMeta(videoId: string): Promise<Track>;
    reportPlayback(videoId: string): Promise<void>;
    reportWatchTime(videoId: string, startSec: number): Promise<void>;
    publish(state: PlayerState): void;
    command(cmd: PlayerCommand): void;
    saveQueue(q: PersistedQueue): void;
    loadQueue(): Promise<PersistedQueue | undefined>;
    onCommand(cb: (cmd: PlayerCommand) => void): Unsubscribe;
    onState(cb: (s: PlayerState) => void): Unsubscribe;
    current(): Promise<PlayerState>;
  };
  lyrics: {
    get(track: Track, durationSec: number): Promise<Lyrics | null>;
    setOffset(videoId: string, offset: number): Promise<void>;
  };
  settings: {
    get(): Promise<Settings>;
    set(patch: Partial<Settings>): Promise<Settings>;
    onChanged(cb: (s: Settings) => void): Unsubscribe;
  };
  themes: {
    list(): Promise<ThemeInfo[]>;
    import(): Promise<ThemeInfo | null>;
    openFolder(): Promise<void>;
    onChanged(cb: (themes: ThemeInfo[]) => void): Unsubscribe;
    artColor(url: string): Promise<{ accent: string; dark: string } | null>;
  };
  scrobble: {
    status(): Promise<ScrobblerStatus>;
    setListenBrainzToken(token: string): Promise<{ ok: boolean; username?: string; error?: string }>;
    clearListenBrainz(): Promise<void>;
    setLastfmCredentials(apiKey: string, secret: string): Promise<{ ok: boolean; error?: string }>;
    connectLastfm(): Promise<{ ok: boolean; username?: string; error?: string }>;
    clearLastfm(): Promise<void>;
    onStatus(cb: (s: ScrobblerStatus) => void): Unsubscribe;
  };
  hotkeys: {
    status(): Promise<Record<HotkeyAction, HotkeyStatus>>;
    /** Release global shortcuts while the settings page records a new one. */
    suspend(on: boolean): Promise<void>;
  };
  updates: {
    status(): Promise<UpdateStatus>;
    check(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): Unsubscribe;
  };
  app: {
    info(): Promise<AppInfo>;
    openLogs(): Promise<void>;
    openExternal(url: string): Promise<void>;
    toggleMini(): Promise<void>;
    showMain(): Promise<void>;
    closeMini(): Promise<void>;
    setTitleBar(colors: { color: string; symbolColor: string }): void;
    zoom(delta: 'in' | 'out' | 'reset' | number): Promise<number>;
    onZoom(cb: (z: number) => void): Unsubscribe;
    onNavigate(cb: (route: string) => void): Unsubscribe;
    logError(message: string): void;
    /** Real OS full screen for the main window; the renderer hides its chrome while it is on. */
    setFullScreen(on: boolean): Promise<boolean>;
    onFullScreen(cb: (on: boolean) => void): Unsubscribe;
  };
}

declare global {
  interface Window {
    ytp: YtpApi;
  }
}
