# YTPlayer architecture

## Decision: Plan A (fully custom UI)

Phase 0 tested whether a custom client can sign in, read the library, play audio and write
changes reliably. Plan A was chosen. The reasons, with what was measured:

| Check | Result |
| --- | --- |
| Stream resolution (youtubei.js 18, `YTMUSIC` client) | Pass. Opus 146 kbps resolved and deciphered in about 0.7–1.5 s |
| Full-file access (seeking) | Pass, but only with a PO token (see below). Without one, Google returns 403 after about 1 MB |
| Real `<audio>` playback in Chromium | Pass. Plays, seeks to 50%, and reaches `ended` |
| URL longevity | Pass. A range request against the same URL still returned 206 after 11 minutes (automated test). URLs carry `expire` (about 6 h), and the player re-resolves on a 403 and resumes at the same position |
| YouTube Music lyrics (unsynced) | Pass |
| Sign-in, authenticated reads, writes, history | Implemented against youtubei.js's cookie auth. These checks need a real Google sign-in, so the user runs them (see `VERIFY.md`) |

### Plan B was rejected

Plan B wraps music.youtube.com. Without Premium, that page plays ads, and ads are what the
owner wants to avoid. **This choice goes against YouTube's Terms of Service, and the owner
has explicitly accepted that risk.**

### Proof-of-Origin (PO) tokens

YouTube now requires a WebPO token on media requests. To get one:

1. `src/renderer/botguard.html` runs in a **hidden, sandboxed window** with its own
   in-memory session. It holds no cookies and has no Node access.
2. It downloads Google's BotGuard challenge (through an allow-listed fetch proxy in the main
   process), runs it in real Chromium, gets an integrity token and builds a `WebPoMinter`
   (from `bgutils-js`).
3. For each track, the main process asks it to mint a token bound to the video ID
   (`src/main/potoken.ts`). That token goes to the player request and is added to the
   stream URL as `pot`.

This is the one place where remote code runs: Google's BotGuard interpreter. It's limited
to that isolated window. The main UI renderer runs no remote code.

### Signing in

The owner asked for "OAuth with Google". There are two kinds of OAuth, and neither works here:

- **Google OAuth for the YouTube Data API** can't reach YouTube Music's home feed, library
  views or streams.
- **YouTube TV device-code OAuth** (which youtubei.js supports) has been restricted for
  YouTube Music clients and doesn't give consistent results.

So signing in uses Google's own sign-in page inside the app (a dedicated persistent
Chromium session, `persist:google`). The sign-in window uses Electron's own user agent:
claiming to be Chrome while the browser's other signals disagree gets the sign-in rejected.
Everything else uses a desktop Chrome user agent. The user types the password and 2FA on Google's page; the app never
sees them. Once `music.youtube.com` loads with `SAPISID` / `__Secure-3PAPISID` cookies
present, the cookie header is encrypted with `safeStorage` and passed to youtubei.js, which
signs each request with `SAPISIDHASH`.

**When Google blocks the embedded window.** Google decides per sign-in whether a browser is
"secure" and may reject the in-app window ("This browser or app may not be secure") using
signals the app can't control. The app doesn't try to get around that check. When the window
lands on Google's `signin/rejected` page, it closes and the sign-in screen switches to
**Use your browser's session**: the user signs in to music.youtube.com in a private window of
their own browser, copies one request's headers (or "Copy as cURL", or a JSON cookie export),
and pastes them. `parsePastedCookies` pulls out the cookie list, requires `SAPISID` /
`__Secure-3PAPISID`, writes the cookies into `persist:google` (so the refresh below keeps
working) and stores the header encrypted. The app then lists accounts; if YouTube doesn't
accept the session, it puts back the previous one and shows an error. The pasted text never
leaves the main process and is never logged. A private window is used so the browser doesn't
keep rotating the same session; the user must close it without signing out.

- **Brand accounts and multiple channels:** `account.getInfo(true)` lists every
  account and channel. Choosing one sets `account_index` (authuser) and
  `on_behalf_of_user` (the brand page ID).
- **Session expiry:** Google's short-lived cookies need renewing about every 10 minutes.
  `auth.ts` does what an open YouTube tab does: it calls `accounts.youtube.com/RotateCookies`
  from the `persist:google` session at the interval Google returns, backing off on failure.
  `ytm.ts` sends the newest cookies with every request. If a call still fails with an auth
  error, the app renews again and loads music.youtube.com in a hidden window. If that fails
  too, the UI shows a "Session expired, sign in again" banner. Sessions Chrome has locked to
  the device (`__Secure-*PSIDRTS` cookies) can't be renewed from a copy.
- **Cookies only go to Google:** the InnerTube client's `fetch` refuses any host outside
  Google's and YouTube's domains.

### History

`TrackInfo.addToWatchHistory()` sends the same playback-stats ping the web player sends.
`updateWatchTime` runs at intervals while a track plays. The user checks that plays appear
in their YouTube Music history (`VERIFY.md`).

## Process layout

```
main (Node)
├─ ytm.ts        youtubei.js session, normalized DTOs, stream resolution, writes, history
├─ auth.ts       sign-in window, pasted-session import, cookie capture/refresh, sign out
├─ potoken.ts    hidden BotGuard window → WebPO minter
├─ player-hub.ts the main-process side of PlayerService: mirrors state from the renderer and
│                fans it out to Discord, scrobblers, tray, mini player and taskbar controls
├─ discord.ts, scrobble/*, lyrics.ts, themes.ts, tray.ts, mini.ts, hotkeys.ts, updater.ts
└─ store.ts      electron-store settings + safeStorage secrets
preload (typed bridge, contextIsolation, no Node in renderer)
renderer (React + Vite)
├─ player/PlayerService.ts   the PlayerService interface + <audio> engine + queue
└─ views/…                   Home, Search, Library, Playlist/Album, Artist, Now Playing, Settings
```

### PlayerService

The renderer owns the `<audio>` element. `PlayerService` exposes `track, artist, album, art,
duration, position, isPlaying` and events. Each change goes over IPC to `player-hub.ts`
(about 4 times a second, and immediately on track or play/pause changes). Every other
feature reads only that hub. If the playback engine changed, Discord, the scrobblers,
the tray and the rest would keep working without changes.

## Security baseline

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on every window.
  The renderer gets only the typed `window.ytp` bridge.
- A strict CSP on app pages. Media comes only from `*.googlevideo.com`, images only from
  Google's image CDNs.
- Secrets (Google cookies, ListenBrainz token, Last.fm key, secret and session key) are
  stored only through `safeStorage`. Logs redact cookie names, tokens and keys.
