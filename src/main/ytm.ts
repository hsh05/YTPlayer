/* eslint-disable @typescript-eslint/no-explicit-any */
// YouTube Music access through youtubei.js (InnerTube). Everything returned to the renderer is
// normalized into the small DTOs in @shared/types so UI code never touches parser classes.
import vm from 'node:vm';
import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import { app } from 'electron';
import { Innertube, Parser, Platform, UniversalCache, YTNodes } from 'youtubei.js';
import type {
  AccountChoice,
  ArtistPage,
  AuthState,
  HomeFeed,
  ItemKind,
  LibraryPage,
  LikeStatus,
  MediaItem,
  PlaylistPage,
  SearchResults,
  Shelf,
  StreamInfo,
  Track
} from '@shared/types';
import { authEvents, getCookie, refreshSession } from './auth';
import { log } from './logger';
import { mintPoToken } from './potoken';
import { getSettings, updateSettings } from './store';
import { CHROME_UA } from './env';

// youtubei.js needs a JS evaluator to run the player's signature / n-parameter transforms.
// node:vm with a fresh context and a timeout keeps the player code away from our globals.
Platform.shim.eval = (data: { output: string }, env: Record<string, unknown>) =>
  vm.runInNewContext(
    `(function(){${data.output}\nreturn process(${JSON.stringify(env.n ?? '')}, ${JSON.stringify(env.sp ?? '')}, ${JSON.stringify(env.sig ?? '')});})()`,
    {},
    { timeout: 5000 }
  );

let yt: Innertube | null = null;
let creating: Promise<Innertube> | null = null;
let expired = false;

// Cookies may be sent only to Google/YouTube. youtubei.js only talks to those hosts, but enforce it anyway.
const GOOGLE_HOST = /(^|\.)(youtube\.com|google\.com|googleapis\.com|googlevideo\.com|ytimg\.com|youtubei\.googleapis\.com)$/;
const guardedFetch: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (!GOOGLE_HOST.test(url.hostname)) throw new Error(`Blocked non-Google request from InnerTube client: ${url.hostname}`);
  // The client keeps the cookies it was created with (and passes them in init, which overrides the
  // request's own headers); send the renewed ones instead.
  const cookie = getCookie();
  if (cookie && init?.headers) {
    const headers = new Headers(init.headers);
    if (headers.has('cookie')) {
      headers.set('cookie', cookie);
      init = { ...init, headers };
    }
  }
  let res: Response;
  if (input instanceof Request) {
    const headers = new Headers(input.headers);
    headers.set('user-agent', CHROME_UA);
    res = await fetch(new Request(input, { headers }), init);
  } else res = await fetch(input, init);
  if (getCookie() && url.pathname.startsWith('/youtubei/') && res.ok) await noteSignedOut(res.clone());
  return res;
};

// When Google expires the saved cookies, YouTube doesn't fail requests: it answers them as a
// signed-out visitor. Count those answers for each authed() call (AsyncLocalStorage, so calls running
// at the same time don't see each other's), so it can notice. Only YouTube Music web (WEB_REMIX)
// answers count: it always sends the cookies, while the clients used for streams don't sign in.
const callState = new AsyncLocalStorage<{ signedOut: number }>();
async function noteSignedOut(res: Response): Promise<void> {
  try {
    const ctx = ((await res.json()) as any)?.responseContext;
    const params: { key: string; value: string }[] = (ctx?.serviceTrackingParams ?? []).flatMap((s: any) => s.params ?? []);
    const get = (k: string): string | undefined => params.find((p) => p.key === k)?.value;
    const st = callState.getStore();
    if (st && get('c') === 'WEB_REMIX' && get('logged_in') === '0') st.signedOut++;
  } catch {
    /* not JSON */
  }
}

async function create(): Promise<Innertube> {
  const cookie = getCookie();
  const { accountIndex, pageId } = getSettings().account;
  const client = await Innertube.create({
    cookie,
    account_index: cookie ? accountIndex : undefined,
    on_behalf_of_user: cookie ? pageId : undefined,
    cache: new UniversalCache(true, join(app.getPath('userData'), 'innertube-cache')),
    fetch: guardedFetch,
    user_agent: CHROME_UA,
    retrieve_player: true
  } as any);
  log.info(`[ytm] session ready, logged_in=${client.session.logged_in}`);
  return client;
}

export async function client(): Promise<Innertube> {
  if (yt) return yt;
  creating ??= create()
    .then((c) => (yt = c))
    .finally(() => (creating = null));
  return creating;
}

export function resetClient(): void {
  yt = null;
  expired = false;
}

let refreshing: Promise<boolean> | null = null;

/** The session is dead: stop refreshing until the user signs in again, and tell the UI. */
function markExpired(why: string): void {
  if (expired) return;
  expired = true;
  log.warn(`[ytm] session expired: ${why}`);
  authEvents.emit('changed');
}

/** Refreshes the cookies, one refresh at a time. */
async function recover(reason: string): Promise<boolean> {
  if (expired) return false;
  refreshing ??= (async () => {
    log.warn('[ytm] auth failure, refreshing session:', reason);
    const ok = await refreshSession();
    resetClient();
    if (!ok) markExpired('refresh found no Google session');
    return ok;
  })().finally(() => (refreshing = null));
  return refreshing;
}

const isAuthError = (msg: string): boolean => /401|403|sign in|logged in|UNAUTHENTICATED|login required/i.test(msg);

/** The retry after a refresh. A refresh only proves cookies exist, not that YouTube accepts them, so
 *  if YouTube still answers signed out, the session is dead: say so instead of refreshing forever. */
async function retryAfterRefresh<T>(fn: (c: Innertube) => Promise<T>): Promise<T> {
  const st = { signedOut: 0 };
  try {
    const result = await callState.run(st, async () => fn(await client()));
    if (st.signedOut) markExpired('still signed out after a refresh');
    return result;
  } catch (err: any) {
    if (getCookie() && isAuthError(String(err?.message ?? err))) {
      markExpired('still signed out after a refresh');
      throw new Error('SESSION_EXPIRED');
    }
    throw err;
  }
}

/** Wraps authenticated calls: on 401/403-style failures, or a signed-out answer, refresh the cookies
 *  once and retry. Signed-out answers are still returned when the session is dead (public content
 *  keeps working); calls that need the account fail with SESSION_EXPIRED. */
async function authed<T>(fn: (c: Innertube) => Promise<T>): Promise<T> {
  const c = await client();
  const st = { signedOut: 0 };
  let result: T;
  try {
    result = await callState.run(st, () => fn(c));
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    if (!getCookie() || !isAuthError(msg)) throw err;
    if (!(await recover(msg))) throw new Error('SESSION_EXPIRED');
    return retryAfterRefresh(fn);
  }
  if (st.signedOut && getCookie() && (await recover('YouTube answered as signed out'))) return retryAfterRefresh(fn);
  return result;
}

/** YouTube answers a request with dead cookies as a signed-out visitor instead of failing. Turn that
 *  into an error authed() recognizes, so it refreshes the session (or reports it expired). */
function assertSignedIn(data: any): void {
  if (!getCookie()) return;
  const params = (data?.responseContext?.serviceTrackingParams ?? []).flatMap((s: any) => s.params ?? []);
  if (params.find((p: any) => p.key === 'logged_in')?.value === '0') throw new Error('login required: YouTube treated the request as signed out');
}

// ---------- normalization helpers ----------

const txt = (t: any): string => (t == null ? '' : typeof t === 'string' ? t : (t.toString?.() ?? t.text ?? ''));

function bestThumb(list: any): string | undefined {
  const arr: any[] = Array.isArray(list) ? list : (list?.contents ?? list?.thumbnails ?? []);
  if (!arr?.length) return undefined;
  const best = [...arr].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  return upscale(best?.url);
}

/** lh3/yt3 image URLs encode their size; request a larger square for crisp art. */
export function upscale(url?: string, size = 544): string | undefined {
  if (!url) return url;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) return url.replace(/=w\d+-h\d+[^&?#]*$/, `=w${size}-h${size}-l90-rj`);
  return url.replace(/^\/\//, 'https://');
}

function kindOf(t: string | undefined): ItemKind {
  switch (t) {
    case 'song':
    case 'video':
    case 'album':
    case 'artist':
    case 'playlist':
      return t;
    case 'library_artist':
      return 'artist';
    case 'non_music_track':
      return 'video';
    default:
      return 'unknown';
  }
}

function idFromEndpoint(ep: any): { kind?: ItemKind; id?: string } {
  const p = ep?.payload ?? {};
  if (p.videoId) return { kind: 'song', id: p.videoId };
  if (p.browseId) {
    const b: string = p.browseId;
    const pageType: string = ep?.metadata?.page_type ?? p.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType ?? '';
    if (/ARTIST|USER_CHANNEL/.test(pageType) || b.startsWith('UC')) return { kind: 'artist', id: b };
    if (/ALBUM/.test(pageType) || b.startsWith('MPRE')) return { kind: 'album', id: b };
    if (/PLAYLIST/.test(pageType) || b.startsWith('VL')) return { kind: 'playlist', id: b.replace(/^VL/, '') };
    return { kind: 'unknown', id: b };
  }
  if (p.playlistId) return { kind: 'playlist', id: p.playlistId };
  return {};
}

/** Search rows only carry the length as text ("Song • Artist • Album • 4:44"). */
function durationFromText(i: any): number | undefined {
  const parts = [txt(i.subtitle), ...(i.flex_columns ?? []).map((c: any) => txt(c?.title))].join(' • ');
  const m = parts.match(/(?:^|[^\d:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\d:])/g);
  if (!m) return undefined;
  const last = m[m.length - 1].replace(/^[^\d]/, '');
  return last.split(':').reduce((a, n) => a * 60 + Number(n), 0) || undefined;
}

function trackFromListItem(i: any): Track | undefined {
  const videoId = i.id ?? i.video_id ?? i.endpoint?.payload?.videoId ?? i.overlay?.content?.endpoint?.payload?.videoId;
  if (!videoId) return undefined;
  const artists = (i.artists ?? i.authors ?? (i.author ? [i.author] : []))
    .filter((a: any) => a?.name)
    .map((a: any) => ({ id: a.channel_id, name: a.name }));
  return {
    videoId,
    title: txt(i.title) || i.name || 'Unknown',
    artists: artists.length ? artists : [{ name: typeof i.author === 'string' ? i.author : txt(i.subtitle) || 'Unknown artist' }],
    album: i.album?.name ? { id: i.album.id, name: i.album.name } : undefined,
    durationSec: i.duration?.seconds || durationFromText(i) || undefined,
    thumbnail: bestThumb(i.thumbnail ?? i.thumbnails),
    setVideoId: i.set_video_id ?? i.setVideoId,
    explicit: (i.badges ?? []).some((b: any) => /EXPLICIT/i.test(b.icon_type ?? '')) || undefined
  };
}

function itemFromNode(n: any): MediaItem | undefined {
  if (!n) return undefined;
  if (n.is?.(YTNodes.MusicResponsiveListItem) || n.type === 'MusicResponsiveListItem') {
    const kind = kindOf(n.item_type);
    if (n.item_type === 'podcast_show') return undefined;
    const fromEp = idFromEndpoint(n.endpoint);
    const id = (n.id ?? fromEp.id)?.replace(/^VL(?=PL|RD|OL|LM|SE)/, '');
    if (!id) return undefined;
    const k = kind === 'unknown' ? (fromEp.kind ?? 'unknown') : kind;
    const track = k === 'song' || k === 'video' ? trackFromListItem(n) : undefined;
    return {
      kind: k,
      id,
      title: n.title ?? n.name ?? txt(n.flex_columns?.[0]?.title),
      subtitle: track ? track.artists.map((a) => a.name).join(', ') : txt(n.subtitle) || n.author?.name || n.subscribers,
      thumbnail: bestThumb(n.thumbnail),
      track
    };
  }
  if (n.is?.(YTNodes.MusicTwoRowItem) || n.type === 'MusicTwoRowItem') {
    const fromEp = idFromEndpoint(n.endpoint);
    const kind = kindOf(n.item_type) === 'unknown' ? (fromEp.kind ?? 'unknown') : kindOf(n.item_type);
    const id = n.id ?? fromEp.id;
    if (!id) return undefined;
    const thumb = bestThumb(n.thumbnail);
    const track: Track | undefined =
      kind === 'song' || kind === 'video'
        ? {
            videoId: id,
            title: txt(n.title),
            artists: (n.artists ?? (n.author ? [n.author] : [])).map((a: any) => ({ id: a.channel_id, name: a.name })),
            thumbnail: thumb
          }
        : undefined;
    if (track && !track.artists.length) track.artists = [{ name: txt(n.subtitle) }];
    return { kind, id, title: txt(n.title), subtitle: txt(n.subtitle), thumbnail: thumb, track };
  }
  if (n.type === 'MusicMultiRowListItem') {
    const { kind, id } = idFromEndpoint(n.on_tap);
    if (!id) return undefined;
    return { kind: kind ?? 'unknown', id, title: txt(n.title), subtitle: txt(n.subtitle), thumbnail: bestThumb(n.thumbnail) };
  }
  return undefined;
}

const items = (arr: any): MediaItem[] => ((arr ?? []) as any[]).map(itemFromNode).filter((x): x is MediaItem => !!x);

// ---------- auth / account ----------

export async function authState(): Promise<AuthState> {
  // Dev-only: browse signed-out to exercise the UI without an account. Never active in packaged builds.
  if (!app.isPackaged && process.env.YTP_GUEST && !getCookie()) return { signedIn: true, account: { name: 'Guest (dev)', accountIndex: 0, selected: true } };
  if (!getCookie()) return { signedIn: false, expired };
  try {
    const c = await client();
    if (!c.session.logged_in) return { signedIn: false, expired: true };
    // Cookies present but rejected: keep the app usable (public content still plays) and show the
    // "session expired" banner.
    if (expired) return { signedIn: true, expired: true };
    const accounts = await listAccounts().catch(() => []);
    return { signedIn: true, account: accounts.find((a) => a.selected) ?? accounts[0] };
  } catch (e) {
    log.warn('[ytm] authState failed', e);
    return { signedIn: !!getCookie(), expired };
  }
}

function findKey(obj: any, key: string, depth = 0): any {
  if (!obj || typeof obj !== 'object' || depth > 12) return undefined;
  if (key in obj) return obj[key];
  for (const v of Object.values(obj)) {
    const r = findKey(v, key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

/** All Google accounts in this browser session plus their brand accounts / channels. */
export async function listAccounts(): Promise<AccountChoice[]> {
  const c = await client();
  if (!c.session.logged_in) return [];
  const { accountIndex, pageId } = getSettings().account;
  const list: any[] = await c.account.getInfo(true);
  return list.map((a) => {
    const payload = a.endpoint?.payload ?? {};
    const tokens = findKey(payload, 'supportedTokens') as any[] | undefined;
    const pid: string | undefined = tokens?.find((t) => t.pageIdToken)?.pageIdToken?.pageId;
    const idx = Number(tokens?.find((t) => t.accountSigninToken)?.accountSigninToken?.signinUrl?.match(/authuser=(\d+)/)?.[1] ?? accountIndex);
    return {
      name: txt(a.account_name),
      handle: txt(a.channel_handle) || txt(a.account_byline) || undefined,
      thumbnail: bestThumb(a.account_photo),
      accountIndex: idx,
      pageId: pid,
      selected: !!a.is_selected || (pid !== undefined && pid === pageId)
    };
  });
}

export async function selectAccount(choice: Pick<AccountChoice, 'accountIndex' | 'pageId'>): Promise<void> {
  updateSettings({ account: { accountIndex: choice.accountIndex, pageId: choice.pageId } });
  resetClient();
  await client();
}

// ---------- browse ----------

export async function home(): Promise<HomeFeed> {
  return authed(async (c) => {
    let feed = await c.music.getHomeFeed();
    const shelves: Shelf[] = [];
    const take = (f: typeof feed): void => {
      for (const s of (f.sections ?? []) as any[]) {
        const list = items(s.contents);
        if (list.length) shelves.push({ title: txt(s.header?.title) || 'For you', items: list });
      }
    };
    take(feed);
    // Home is paginated; one continuation gives a fuller page without slowing first paint much.
    for (let i = 0; i < 2 && feed.has_continuation; i++) {
      feed = await feed.getContinuation();
      take(feed);
    }
    return { shelves };
  });
}

export async function search(query: string): Promise<SearchResults> {
  return authed(async (c) => {
    const r = await c.music.search(query);
    const card = (r.contents ?? []).find((x: any) => x.type === 'MusicCardShelf') as any;
    let top: MediaItem | undefined;
    if (card) {
      const { kind, id } = idFromEndpoint(card.on_tap);
      if (id) {
        top = { kind: kind ?? 'unknown', id, title: txt(card.title), subtitle: txt(card.subtitle), thumbnail: bestThumb(card.thumbnail) };
        if (kind === 'song') {
          const parts = txt(card.subtitle).split(' • ');
          top.track = { videoId: id, title: top.title, artists: [{ name: parts[1] ?? parts[0] ?? '' }], thumbnail: top.thumbnail };
        }
      }
    }
    // Results arrive either as typed shelves or (current layout) a flat list of single-item sections.
    const all: MediaItem[] = [];
    for (const sec of (r.contents ?? []) as any[]) {
      if (sec.type === 'MusicCardShelf') continue;
      all.push(...items(sec.contents));
    }
    const seen = new Set<string>();
    const uniq = all.filter((i) => (seen.has(i.kind + i.id) ? false : (seen.add(i.kind + i.id), true)));
    const by = (k: ItemKind): MediaItem[] => uniq.filter((i) => i.kind === k);
    return {
      query,
      top: top ?? uniq[0],
      songs: by('song'),
      videos: by('video'),
      albums: [...by('album'), ...by('single')],
      artists: by('artist'),
      playlists: by('playlist')
    };
  });
}

export async function searchSuggestions(query: string): Promise<string[]> {
  const c = await client();
  const sections = await c.music.getSearchSuggestions(query);
  const out: string[] = [];
  for (const s of sections as any[]) for (const i of s.contents ?? []) if (i.suggestion) out.push(txt(i.suggestion));
  return out.slice(0, 8);
}

export async function library(): Promise<LibraryPage> {
  return authed(async (c) => {
    const res: any = await c.actions.execute('/browse', { browseId: 'FEmusic_library_landing', client: 'YTMUSIC' } as any);
    assertSignedIn(res.data);
    // Parsed by hand: youtubei.js's Library throws as soon as the page holds anything but a Grid or
    // MusicShelf (a signed-out page holds an ItemSection). Take every grid and shelf on the page,
    // wherever it sits, and ignore the rest.
    const page: any = Parser.parseResponse(res.data);
    const out: MediaItem[] = [];
    const conts: string[] = [];
    for (const g of (page.contents_memo?.getType(YTNodes.Grid) ?? []) as any[]) {
      out.push(...items(g.items));
      if (typeof g.continuation === 'string') conts.push(g.continuation);
    }
    for (const sh of (page.contents_memo?.getType(YTNodes.MusicShelf) ?? []) as any[]) {
      out.push(...items(sh.contents));
      if (typeof sh.continuation === 'string') conts.push(sh.continuation);
    }
    let token: string | undefined = conts[0];
    for (let i = 0; token && i < 5; i++) {
      const next: any = await c.actions.execute('/browse', { client: 'YTMUSIC', continuation: token, parse: true } as any);
      const cc: any = next.continuation_contents;
      out.push(...items(cc?.items ?? cc?.contents));
      token = typeof cc?.continuation === 'string' ? cc.continuation : undefined;
    }
    const seen = new Set<string>();
    const playlists = out.filter((i) => (i.kind === 'playlist' || i.kind === 'unknown') && !seen.has(i.id) && (seen.add(i.id), true));
    if (!playlists.some((p) => p.id === 'LM')) playlists.unshift({ kind: 'playlist', id: 'LM', title: 'Liked music', subtitle: 'Auto playlist' });
    return { playlists };
  });
}

/** Playlists the user can add songs to. */
export async function editablePlaylists(): Promise<MediaItem[]> {
  const lib = await library();
  return lib.playlists.filter((p) => p.id !== 'LM' && p.id !== 'SE' && !p.id.startsWith('RDCLAK'));
}

function header(h: any): { title: string; subtitle?: string; description?: string; thumbnail?: string } {
  const inner = h?.header ?? h; // MusicEditablePlaylistDetailHeader wraps another header
  return {
    title: txt(inner?.title),
    subtitle: [txt(inner?.subtitle), txt(inner?.second_subtitle)].filter(Boolean).join(' • ') || undefined,
    description: txt(inner?.description?.description ?? inner?.description) || undefined,
    thumbnail: bestThumb(inner?.thumbnail ?? inner?.thumbnails)
  };
}

export async function playlist(id: string): Promise<PlaylistPage> {
  return authed(async (c) => {
    let pl = await c.music.getPlaylist(id);
    const h = header(pl.header);
    const tracks: Track[] = [];
    const add = (arr: any[]): void => {
      for (const i of arr ?? []) {
        const t = i.type === 'MusicResponsiveListItem' ? trackFromListItem(i) : undefined;
        if (t) tracks.push({ ...t, thumbnail: t.thumbnail ?? h.thumbnail });
      }
    };
    add(pl.items as any);
    for (let i = 0; i < 40 && pl.has_continuation; i++) {
      pl = await pl.getContinuation();
      add(pl.items as any);
    }
    return {
      id,
      kind: 'playlist',
      ...h,
      title: h.title || (id === 'LM' ? 'Liked music' : 'Playlist'),
      tracks,
      editable: (pl.header as any)?.type === 'MusicEditablePlaylistDetailHeader' && id !== 'LM'
    };
  });
}

export async function album(id: string): Promise<PlaylistPage> {
  return authed(async (c) => {
    const al = await c.music.getAlbum(id);
    const h = header(al.header);
    const artistName = (al.header as any)?.strapline_text_one ? txt((al.header as any).strapline_text_one) : (al.header as any)?.author?.name;
    const tracks = (al.contents as any[])
      .map(trackFromListItem)
      .filter((t): t is Track => !!t)
      .map((t) => ({
        ...t,
        thumbnail: h.thumbnail,
        album: { id, name: h.title },
        artists: t.artists.length && t.artists[0].name !== 'Unknown artist' ? t.artists : [{ name: artistName ?? '' }]
      }));
    return { id, kind: 'album', ...h, tracks, editable: false };
  });
}

export async function artist(id: string): Promise<ArtistPage> {
  return authed(async (c) => {
    const ar = await c.music.getArtist(id);
    const h = header(ar.header);
    let topSongs: Track[] = [];
    const shelves: Shelf[] = [];
    for (const s of ar.sections as any[]) {
      if (s.type === 'MusicShelf') topSongs = (s.contents ?? []).map(trackFromListItem).filter(Boolean);
      else {
        const list = items(s.contents);
        if (list.length) shelves.push({ title: txt(s.header?.title), items: list });
      }
    }
    return { id, name: h.title, description: h.description, thumbnail: h.thumbnail, topSongs, shelves };
  });
}

/** Radio / autoplay continuation for a track. */
export async function upNext(videoId: string, playlistId?: string): Promise<Track[]> {
  return authed(async (c) => {
    const panel: any = playlistId
      ? await (await c.music.getInfo(videoId)).getUpNext(true).catch(() => c.music.getUpNext(videoId, true))
      : await c.music.getUpNext(videoId, true);
    return ((panel?.contents ?? []) as any[])
      .map((v) => (v.type === 'PlaylistPanelVideoWrapper' ? v.primary : v))
      .filter((v) => v?.video_id)
      .map((v) => ({
        videoId: v.video_id,
        title: txt(v.title),
        artists: (v.artists?.length ? v.artists : [{ name: v.author }]).map((a: any) => ({ id: a.channel_id, name: a.name })),
        album: v.album?.name ? { id: v.album.id, name: v.album.name } : undefined,
        durationSec: v.duration?.seconds || undefined,
        thumbnail: bestThumb(v.thumbnail),
        setVideoId: v.set_video_id
      }));
  });
}

// ---------- playback ----------

const infoCache = new Map<string, { info: any; at: number }>();

async function trackInfo(videoId: string, fresh = false): Promise<any> {
  const hit = infoCache.get(videoId);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.info;
  const po = await mintPoToken(videoId).catch((e) => {
    log.warn('[ytm] PO token mint failed', e);
    return undefined;
  });
  const info = await authed((c) => c.music.getInfo(videoId, po ? ({ po_token: po } as any) : undefined));
  (info as any).__pot = po;
  infoCache.set(videoId, { info, at: Date.now() });
  if (infoCache.size > 30) infoCache.delete(infoCache.keys().next().value!);
  return info;
}

/** Resolves a playable, deciphered audio URL (with a content-bound PO token) for <audio>. */
export async function resolveStream(videoId: string, fresh = false): Promise<StreamInfo> {
  const c = await client();
  const info = await trackInfo(videoId, fresh);
  const status = info.playability_status?.status;
  if (status && status !== 'OK') throw new Error(info.playability_status?.reason || `Not playable (${status})`);
  const quality = getSettings().audioQuality;
  const audio = ((info.streaming_data?.adaptive_formats ?? []) as any[]).filter((f) => f.has_audio && !f.has_video);
  if (!audio.length) throw new Error('No audio formats available');
  // Prefer Opus (webm) at the requested quality, AAC as fallback.
  const sorted = audio.sort((a, b) => b.bitrate - a.bitrate);
  const pick =
    quality === 'low'
      ? sorted[sorted.length - 1]
      : quality === 'balanced'
        ? (sorted.find((f) => f.bitrate <= 140_000) ?? sorted[sorted.length - 1])
        : (sorted.find((f) => f.mime_type.includes('opus')) ?? sorted[0]);
  const raw = await pick.decipher(c.session.player);
  const url = new URL(raw);
  if (info.__pot) url.searchParams.set('pot', info.__pot);
  const expire = Number(url.searchParams.get('expire') ?? 0) * 1000 || Date.now() + 5 * 3600_000;
  return {
    url: url.toString(),
    mimeType: pick.mime_type,
    bitrate: pick.bitrate,
    durationSec: info.basic_info?.duration ?? Math.round(Number(pick.approx_duration_ms ?? 0) / 1000),
    expiresAt: expire,
    loudnessDb: pick.loudness_db
  };
}

/** Full metadata for a track (used when only a videoId is known, e.g. restored queue). */
export async function trackMeta(videoId: string): Promise<Track> {
  const info = await trackInfo(videoId);
  const b = info.basic_info ?? {};
  return {
    videoId,
    title: b.title ?? 'Unknown',
    artists: [{ id: b.channel_id, name: (b.author ?? '').replace(/ - Topic$/, '') }],
    durationSec: b.duration,
    thumbnail: bestThumb(b.thumbnail),
    likeStatus: likeFrom(info)
  };
}

function likeFrom(info: any): LikeStatus | undefined {
  const s = findKey(info?.page?.[1]?.playerOverlays ?? info?.player_overlays, 'likeStatus') ?? findKey(info?.page?.[1], 'likeStatus');
  return s === 'LIKE' || s === 'DISLIKE' || s === 'INDIFFERENT' ? s : undefined;
}

export async function likeStatus(videoId: string): Promise<LikeStatus> {
  return likeFrom(await trackInfo(videoId)) ?? 'INDIFFERENT';
}

/** Registers the play in YouTube Music history, the same way the web player's playback ping does. */
export async function reportPlayback(videoId: string): Promise<void> {
  if (!getCookie()) return;
  try {
    const info = await trackInfo(videoId);
    const res: Response = await info.addToWatchHistory();
    log.info(`[ytm] history ping ${videoId}: ${res.status}`);
  } catch (e) {
    log.warn('[ytm] history ping failed', e);
  }
}

export async function reportWatchTime(videoId: string, startSec: number): Promise<void> {
  if (!getCookie()) return;
  try {
    const info = await trackInfo(videoId);
    await info.updateWatchTime(startSec);
  } catch {
    /* non-critical */
  }
}

export async function lyricsFromYouTube(videoId: string): Promise<string | undefined> {
  try {
    const c = await client();
    const shelf = await c.music.getLyrics(videoId);
    return txt(shelf?.description) || undefined;
  } catch {
    return undefined;
  }
}

// ---------- writes ----------

export async function rate(videoId: string, status: LikeStatus): Promise<void> {
  await authed(async (c) => {
    if (status === 'LIKE') await c.interact.like(videoId);
    else if (status === 'DISLIKE') await c.interact.dislike(videoId);
    else await c.interact.removeRating(videoId);
  });
  infoCache.delete(videoId);
}

export async function addToPlaylist(playlistId: string, videoIds: string[]): Promise<void> {
  await authed((c) => c.playlist.addVideos(playlistId, videoIds));
}

export async function removeFromPlaylist(playlistId: string, videoIds: string[]): Promise<void> {
  await authed((c) => c.playlist.removeVideos(playlistId, videoIds));
}

export async function createPlaylist(title: string, videoIds: string[] = []): Promise<string> {
  const r: any = await authed((c) => c.playlist.create(title, videoIds, 'PRIVATE'));
  return r.playlist_id;
}
