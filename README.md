# YTPlayer

A minimal, futuristic desktop client for **YouTube Music** on Windows, using your own Google account.
Built with Electron, React and TypeScript.

- Your library, playlists, likes, history and recommendations: changes sync with your phone
- Synced lyrics (LRCLIB, with YouTube Music lyrics as a fallback), click a line to jump to it
- Discord Rich Presence
- ListenBrainz scrobbling (Last.fm optional)
- Themes: Dynamic (accent taken from the album art), Dark, AMOLED, Light, plus your own
- Full screen Now Playing (F11)
- System tray, always-on-top mini player, Windows media controls and customizable global hotkeys
- Auto-updates from GitHub Releases

> YTPlayer is an unofficial client and is not affiliated with Google or YouTube.
> Using it may break YouTube's Terms of Service; you use it at your own risk.

## Install

Download `YTPlayer-Setup-x.y.z.exe` from [Releases](https://github.com/hsh05/YTPlayer/releases) and run it.
Builds are unsigned for now, so Windows SmartScreen will warn you: choose **More info → Run anyway**.

## Build from source

Requires Node.js 22+ and Windows.

```powershell
npm install
npm run dev      # run with hot reload
npm run build    # production build into out/
npm run dist     # build the NSIS installer into release/
```

`npm run typecheck` runs the TypeScript checker.

### Releasing

Bump `version` in `package.json`, commit, then push a matching tag:

```powershell
git tag v0.2.0
git push origin v0.2.0
```

The GitHub Actions workflow (`.github/workflows/release.yml`) builds the installer and publishes it
as a GitHub Release. Installed copies pick it up automatically (on launch and every 6 hours).

## Signing in

Click **Sign in with Google**. Google's own sign-in page opens in a separate window; YTPlayer never
sees your password. The resulting session cookies are stored by Electron in the app's profile and are
only ever sent to Google/YouTube hosts. Sign out from **Settings → Account**.

Google sometimes refuses sign-in inside apps ("This browser or app may not be secure"). When that
happens, YTPlayer switches to **Use your browser's session**: sign in to music.youtube.com in a private
window of Chrome or Edge, copy the request headers of one of its requests from DevTools (F12 → Network),
paste them into YTPlayer, then close the private window without signing out. The steps are shown in the
app. Only the cookies are kept, encrypted with Windows' data protection, and they're only sent to
Google/YouTube.

## ListenBrainz

1. Go to <https://listenbrainz.org/settings/> and copy your **User token**.
2. In YTPlayer open **Settings → Scrobbling** and paste it, then press **Connect**.
3. You should see **Connected as <your name>**.

The token is encrypted with Windows' data protection (Electron `safeStorage`) and is never written to logs.
A track is sent as "playing now" when it starts and submitted as a listen after you have played half of it
or 4 minutes, whichever comes first. Tracks of 30 seconds or less are not submitted. Listens that cannot be
sent (offline, server trouble) wait in a queue on disk and are retried.

## Last.fm (optional)

Last.fm needs your own API account:

1. Create one at <https://www.last.fm/api/account/create> (the callback URL can be left empty).
2. **Settings → Scrobbling → Set up Last.fm**, paste the API key and shared secret, press **Save**.
3. Press **Connect Last.fm**, approve YTPlayer in the browser tab that opens, and come back.

## Themes

Themes are JSON files in `%APPDATA%\YTPlayer\themes\` (**Settings → Appearance → Open themes folder**).
Changes are picked up live. You can also use **Import theme…** to copy one in.

A theme overrides CSS variables, and can optionally ship a CSS file next to it:

```json
{
  "id": "synthwave",
  "name": "Synthwave",
  "author": "you",
  "dynamic": false,
  "css": "synthwave.css",
  "variables": {
    "--bg": "#120420",
    "--text": "#fdf0ff",
    "--accent": "#ff3cac",
    "--accent-2": "#2bd2ff",
    "--radius": "6px"
  }
}
```

The full example is in [`examples/themes`](examples/themes). Set `"dynamic": true` to have `--accent`
follow the album art. Every variable is listed in
[`src/renderer/src/styles/theme.css`](src/renderer/src/styles/theme.css); the most useful are
`--bg`, `--bg-elev`, `--text`, `--text-dim`, `--accent`, `--accent-2`, `--accent-contrast`, `--radius`,
`--blur`, `--font-body`, `--font-display`, `--backdrop-art-opacity` and `--backdrop-gradient`.

For safety, values containing `url(`, `@import`, braces or angle brackets are ignored, and theme CSS
has `@import` and non-`data:` `url()` removed, so a theme can't load anything from the internet.

## Keyboard shortcuts

| In the app | |
|---|---|
| Space | Play / pause |
| Ctrl + F, Ctrl + L, / | Search |
| Alt + ← / → | Back / forward |
| Ctrl + + / − / 0 | Zoom in / out / reset |
| Ctrl + , | Settings |
| Ctrl + Q | Quit (closing the window keeps it in the tray) |
| Enter (on a track) | Play |
| Delete, Alt + ↑ / ↓ (in Up next) | Remove / move |

Global hotkeys (work in the background; change them in **Settings → Global hotkeys**):
Ctrl + Alt + Space (play/pause), Ctrl + Alt + → / ← (next / previous), Ctrl + Shift + M (mini player),
Ctrl + Shift + Y (show / hide). The keyboard's media keys always work through Windows' media controls.

## Privacy

- Google cookies stay in the app's own Electron session and are attached only to requests to Google/YouTube hosts.
- Lyrics are looked up on lrclib.net by title, artist, album and duration only.
- Discord gets the track title, artists, album, cover art URL and a link to the song.
- ListenBrainz/Last.fm get what you play, only if you connect them.
- Logs live in `%APPDATA%\YTPlayer\logs\` (Settings → Updates & about → Open logs folder); tokens and cookies are redacted.

## Known limitations

- **Unofficial API.** YouTube Music has no public API. YTPlayer uses the same internal endpoints as the web
  app (via [youtubei.js](https://github.com/LuanRT/YouTube.js)); YouTube can change them at any time, which may
  break playback until an update ships.
- **Ads aren't played.** Audio is streamed directly, so YouTube's ads aren't shown. This is against YouTube's Terms
  of Service. With YouTube Premium you lose nothing.
- **No downloads or offline playback**, on purpose.
- **Unsigned builds** trigger a SmartScreen warning.
- **Updates need a public repository.** electron-updater reads GitHub Releases anonymously; while the repo is private,
  update checks fail with a 404.
- **Lyrics** come from LRCLIB's community database; some tracks have none, or timing that needs the offset control.
- **Discord** presence requires the Discord desktop app to be running (not the browser version).
- **Media keys** are owned by Windows' media controls, so they can't be used as global hotkeys too.

## License

[MIT](LICENSE)
