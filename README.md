<div align="center">

# YTPlayer

**A minimal desktop client for YouTube Music on Windows.**
Sign in with your own Google account and everything stays in sync with your phone.

[**Download for Windows**](https://github.com/hsh05/YTPlayer/releases/latest) · [Features](#features) · [Getting started](#getting-started) · [Shortcuts](#keyboard-shortcuts) · [Privacy](#privacy)

<img src="docs/screenshots/nowplaying.png" alt="Now Playing screen with large round album art, title, progress bar and controls" width="860">

</div>

> YTPlayer is an unofficial client. It is not affiliated with Google or YouTube.
> Using it may break YouTube's Terms of Service, so you use it at your own risk.

## Features

- 🎵 **Your whole library:** playlists, likes, history and recommendations. Changes sync both ways with YouTube Music.
- 🎤 **Synced lyrics.** Click a line to jump to it.
- 🖥️ **Full screen mode (F11).** When you stop moving the mouse, only the art, title and progress bar stay on screen.
- 🎨 **Themes:**
  - Dynamic, which takes its colour from the album art
  - Dark, AMOLED and Light
  - Your own themes, written as JSON
- 🪟 **Mini player** that stays on top of other windows. Also tray controls, Windows media keys and global hotkeys you can change.
- 🎮 **Discord Rich Presence**, plus **ListenBrainz** scrobbling (Last.fm too, if you want it).
- 🔄 **Automatic updates** from GitHub Releases.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/lyrics.png" alt="Lyrics view"><br><sub><b>Synced lyrics</b>: the current line is highlighted</sub></td>
    <td width="50%"><img src="docs/screenshots/fullscreen.png" alt="Full screen mode"><br><sub><b>Full screen</b>: the controls hide when the mouse is idle</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/search.png" alt="Search results"><br><sub><b>Search</b> songs, videos, albums, artists and playlists</sub></td>
    <td><img src="docs/screenshots/album.png" alt="Album page"><br><sub><b>Albums and playlists</b>: play, shuffle or save to a playlist</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/light.png" alt="Light theme"><br><sub><b>Light theme</b></sub></td>
    <td><img src="docs/screenshots/settings.png" alt="Appearance settings"><br><sub><b>Themes</b>: hover a theme to preview it, or import your own</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/mini.png" alt="Mini player" width="385"><br>
  <sub><b>Mini player</b>: stays on top of other windows</sub>
</p>

## Getting started

### 1. Install

1. Download `YTPlayer-Setup-x.y.z.exe` from the [latest release](https://github.com/hsh05/YTPlayer/releases/latest).
2. Run it.

The builds aren't signed yet, so Windows SmartScreen will show a warning. Choose **More info → Run anyway**.

### 2. Sign in

Click **Sign in with Google**. Google's own sign-in page opens in a separate window, so YTPlayer never sees your password.

<details>
<summary><b>Google says "This browser or app may not be secure"?</b></summary>

Google sometimes refuses to let you sign in inside apps. When that happens, YTPlayer switches to **Use your browser's session**. The app shows each step; in short:

1. Open a private window in Firefox and sign in to music.youtube.com. Chrome and Edge work too, but may lock the session to that browser, so it can expire in YTPlayer within hours.
2. Open DevTools (F12) and go to the **Network** tab.
3. Copy the request headers of any request and paste them into YTPlayer.
4. Close the private window. Don't sign out first.

YTPlayer keeps only the cookies. They are encrypted with Windows' data protection and are only ever sent to Google/YouTube.
</details>

To sign out, go to **Settings → Account**.

### 3. Connect scrobbling (optional)

<details>
<summary><b>ListenBrainz</b></summary>

1. Copy your **User token** from <https://listenbrainz.org/settings/>.
2. In YTPlayer, open **Settings → Scrobbling**, paste the token and press **Connect**.
3. You should now see **Connected as &lt;your name&gt;**.

The token is encrypted with Windows' data protection (Electron `safeStorage`) and is never written to logs.

**When a track counts:**
- It is shown as "playing now" when it starts.
- It is submitted as a listen once you've played half of it or 4 minutes, whichever comes first.
- Tracks of 30 seconds or less are never submitted.

If a listen can't be sent (you're offline, or the server is down), it waits in a queue on disk and is retried later.
</details>

<details>
<summary><b>Last.fm</b></summary>

Last.fm needs an API account of your own:

1. Create one at <https://www.last.fm/api/account/create>. You can leave the callback URL empty.
2. Go to **Settings → Scrobbling → Set up Last.fm**, paste the API key and shared secret, and press **Save**.
3. Press **Connect Last.fm**, approve YTPlayer in the browser tab that opens, then come back to the app.
</details>

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| <kbd>Space</kbd> | Play / pause |
| <kbd>F11</kbd> | Full screen. <kbd>Esc</kbd> exits. |
| <kbd>Ctrl</kbd>+<kbd>F</kbd>, <kbd>Ctrl</kbd>+<kbd>L</kbd> or <kbd>/</kbd> | Search |
| <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd> | Back / forward |
| <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>−</kbd> / <kbd>0</kbd> | Zoom in / out / reset |
| <kbd>Ctrl</kbd>+<kbd>,</kbd> | Settings |
| <kbd>Ctrl</kbd>+<kbd>Q</kbd> | Quit. Closing the window keeps YTPlayer running in the tray. |
| <kbd>Enter</kbd> on a track | Play it |
| <kbd>Delete</kbd>, <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd> in Up next | Remove / move |

**Global hotkeys** work even when YTPlayer is in the background. You can change them in **Settings → Global hotkeys**.

| Shortcut | Action |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Space</kbd> | Play / pause |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>→</kbd> / <kbd>←</kbd> | Next / previous |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd> | Mini player |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Y</kbd> | Show / hide |

Your keyboard's media keys always work, through Windows' media controls.

## Custom themes

Themes are JSON files in `%APPDATA%\YTPlayer\themes\`. To open that folder, go to **Settings → Appearance → Open themes folder**. Changes appear in the app right away. You can also use **Import theme…** to copy a theme file in.

A theme overrides CSS variables. It can also ship a CSS file next to it:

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

- **Full example:** [`examples/themes`](examples/themes).
- **Follow the album art:** set `"dynamic": true` and `--accent` will take its colour from the album art.
- **Every variable** is listed in [`theme.css`](src/renderer/src/styles/theme.css). The most useful ones are `--bg`, `--bg-elev`, `--text`, `--text-dim`, `--accent`, `--accent-2`, `--accent-contrast`, `--radius`, `--blur`, `--font-body`, `--font-display`, `--backdrop-art-opacity` and `--backdrop-gradient`.
- **Safety:** a theme can't load anything from the internet:
  - Variable values that contain `url(`, `@import`, braces or angle brackets are ignored.
  - Theme CSS has `@import` removed, along with every `url()` that isn't a `data:` URL.

## Privacy

- **Google cookies** stay in the app's own session. They are attached only to requests to Google/YouTube hosts.
- **Lyrics** are looked up on lrclib.net using only the title, artist, album and duration.
- **Discord** receives the track title, artists, album, cover art URL and a link to the song.
- **ListenBrainz / Last.fm** receive what you play, and only if you connect them.
- **Logs** are kept in `%APPDATA%\YTPlayer\logs\`, with tokens and cookies redacted. Open them from **Settings → Updates & about → Open logs folder**.

## Known limitations

- **Unofficial API.** YouTube Music has no public API. YTPlayer uses the same internal endpoints as the web app, through [youtubei.js](https://github.com/LuanRT/YouTube.js). YouTube can change those endpoints at any time, which may break playback until an update ships.
- **Ads aren't played.** Audio is streamed directly, so YouTube's ads aren't shown. This is against YouTube's Terms of Service. If you have YouTube Premium, you lose nothing.
- **No downloads or offline playback.** This is on purpose.
- **Unsigned builds**, so Windows SmartScreen shows a warning.
- **Lyrics** come from LRCLIB's community database. Some tracks have no lyrics, and some have timing you'll need to fix with the offset control.
- **Discord** presence only works with the Discord desktop app running, not the browser version.
- **Media keys** belong to Windows' media controls, so they can't also be used as global hotkeys.

## Building from source

You need Windows and Node.js 22 or newer.

```powershell
npm install
npm run dev        # run with hot reload
npm run build      # production build into out/
npm run dist       # build the NSIS installer into release/
npm run typecheck  # check TypeScript types
```

<details>
<summary><b>Publishing a release</b></summary>

1. Bump `version` in `package.json` and commit.
2. Push a matching tag:

```powershell
git tag v0.2.0
git push origin v0.2.0
```

The GitHub Actions workflow ([`release.yml`](.github/workflows/release.yml)) then builds the installer and publishes it as a GitHub Release. Installed copies check for the update when they start and every 6 hours.
</details>

Built with Electron, React and TypeScript.

## License

[MIT](LICENSE)
