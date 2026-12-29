# Verifying YTPlayer

Things I couldn't fully check myself: anything that needs your eyes, your phone, your accounts, or real
hardware keys. Work top to bottom; each item says what to do and what you should see.
Anything that fails: note the step number, then open **Settings → Updates & about → Open logs folder**
and attach `main.log`.

## What I already checked

- TypeScript builds clean; `npm run build` and `npm run dist` succeed (installer: `release\YTPlayer-Setup-0.1.0.exe`).
- Packaged app starts with no errors in the log.
- Automated screenshot runs on your signed-in session: home, search, playback, queue, artist, album,
  now playing, synced lyrics (side panel + full mode), every settings section, Light/AMOLED/Dynamic
  themes, zoom, and the mini player all render.
- A stream URL still played after 11 minutes (no mid-song expiry).

## 1. Install

1. Run `release\YTPlayer-Setup-0.1.0.exe`. SmartScreen warns (unsigned): **More info → Run anyway**.
2. Keep the default per-user install location and finish.
   - ✅ Start-menu and desktop shortcuts named **YTPlayer** with the orbit icon.

## 2. Sign in and browse

1. Launch → **Sign in with Google** → complete Google's page (2FA included).
   - ✅ Home shows your own mixes and shelves; your avatar/name is in **Settings → Account**.
   - If Google shows **"This browser or app may not be secure"**: the window closes by itself after a
     couple of seconds and YTPlayer shows **Use your browser's session** with numbered steps. (You can also
     open it directly with the link under the Sign in button.) Follow the steps:
     1. Firefox (preferred) or Chrome/Edge → new **private** window → music.youtube.com → sign in.
     2. F12 → **Network** → type `browse` in the filter → click **Library** in YouTube Music.
     3. Right-click a `browse` request → **Copy Value → Copy Request Headers**
        (Chrome/Edge: **Copy → Copy as cURL**).
     4. Paste into YTPlayer → **Sign in**. ✅ "Checking with YouTube…", then your Home loads.
     5. Close the private window **without signing out**.
   - Paste something wrong (e.g. only the first few lines). ✅ A red message explains what's missing, and
     you stay on the sign-in screen.
   - Leave YTPlayer running for 30 minutes, then open the log (**Settings → Updates & about**).
     ✅ `[auth] cookies renewed` about every 10 minutes.
   - Restart YTPlayer the next day. ✅ Still signed in.
2. If you have brand accounts: **Settings → Account → Active account** → switch.
   - ✅ Home and Library reload for that account.
3. Open **Library**, a playlist, an album, an artist, and search for something.
   - ✅ All load; track durations show (blank only where YouTube gives none).

## 3. Playback

1. Double-click a song. ✅ Plays within ~2 s; the backdrop fades to its art.
2. Seek with the bar, the arrow keys on the focused bar, and by clicking the ring on Now Playing.
3. Next/previous, shuffle, repeat (off → all → one), volume, mute.
4. Play a long track (10 min+) through to the end. ✅ No stall around the 6–10 minute mark.
5. Let a playlist run unattended for ~30 minutes.
   - ⚠️ **Watch for this:** in my automated runs playback paused by itself about 15 s in, twice. The pause
     came through Windows' media controls (as if something pressed "pause"), not from YTPlayer's own code.
     Tell me if it ever happens to you, and what else was running (other media apps, Bluetooth headset).
6. **Settings → Playback → Audio quality**, change it, skip a track. ✅ Still plays.

## 4. Your account stays in sync (check on your phone)

1. Like a song in YTPlayer. ✅ Within a minute it's in **Liked music** on the phone app.
2. Right-click a song → **Add to playlist** → pick one, and also **New playlist**.
   ✅ Both appear on the phone.
3. In one of your own playlists, right-click → **Remove from playlist**. ✅ Gone on the phone.
4. Play a couple of songs for 30+ s. ✅ They show up in **History** on the phone.

## 5. Lyrics

1. Play a popular song, click the **mic** button in the player bar.
   ✅ Lines light up in time, the active line stays centered, and "LRCLIB" shows at the bottom.
2. Click any line. ✅ Playback jumps there.
3. **Sync offset** → press + a few times. ✅ Highlight shifts later. Skip away and come back:
   ✅ the offset is remembered for that track. Click the value to reset to 0.
4. Now Playing → mic button next to the controls. ✅ The art pane glides to the left and shrinks while the
   lyrics fade and slide in (no jump). Click the mic again: ✅ it animates back to the centered layout.
5. In big lyrics mode, hover the gap between the art pane and the lyrics. ✅ A thin accent line appears and the
   cursor becomes ↔. Drag it left/right: ✅ the art pane and art resize live, lyrics take the rest.
   Double-click the line: ✅ back to the default width. Restart the app: ✅ your width is kept.
   Tab to the line and use ← / → (Shift for bigger steps). ✅ Same resizing from the keyboard.
6. Play something obscure or instrumental. ✅ "No lyrics found" (or plain, unsynced YouTube lyrics).

## 6. Themes and zoom

1. **Settings → Appearance**: hover each theme. ✅ The whole app previews it; leaving the grid reverts.
2. Click **Dynamic**, then change songs. ✅ Accent color follows the album art.
3. **Import theme…** → pick `examples\themes\synthwave.json` from the repo. ✅ It appears and applies (pink accent, glowing titles).
4. **Open themes folder**, edit `synthwave.json` (e.g. change `--accent`) and save.
   ✅ The app updates within a second, no restart.
5. Ctrl + `+` / Ctrl + `-` / Ctrl + `0`, and the zoom slider. ✅ 50–200 %, and it's kept after a restart.

## 7. Discord

Discord **desktop** app must be running.

1. Play a song. ✅ Within ~1 s your profile shows "Listening to YTPlayer" with title, artists, cover,
   a progress bar, and a **Listen on YouTube Music** button (the button is only visible to *other* people).
2. Pause. ✅ Status clears (or shows "Paused · …" if you turn off **Clear status when paused**).
3. Quit Discord, play something, start Discord again. ✅ Presence comes back on its own within ~15 s.
4. Turn the Discord toggle off. ✅ Presence disappears.
5. Press Next 8 times quickly, then wait. ✅ Within ~20 s the status shows the song that's actually playing.

## 8. Tray, window, mini player

1. Close the window (X). ✅ It hides to the tray; music keeps playing.
2. Tray icon: left-click toggles the window; right-click menu has the current song, Play/Pause, Next,
   Previous, Like, Show/Hide, Mini player, Quit. Hover: ✅ tooltip shows "Title — Artist".
3. Turn off **Settings → Window & startup → Close to tray**, close the window. ✅ App quits.
4. **Ctrl + Q** in the window. ✅ Quits for real.
5. Mini player: tray menu → Mini player, or the player-bar button, or **Ctrl + Shift + M**.
   ✅ Small always-on-top window with art, title, controls, seek. Click like, previous, play/pause, next,
   the seek bar, the open and close buttons: ✅ each works on the first click. Drag it by the artwork or
   title somewhere, close and reopen: ✅ same place.
6. Full screen: press **F11**, or the full screen button (four corners) in the player bar or on Now Playing.
   ✅ The window fills the screen and shows only Now Playing: no title bar, left rail, side panel or player
   bar. The controls under the art still work, and lyrics mode (mic button) and its divider work too.
   Leave the mouse still for ~1.5 s: ✅ the cursor, the exit button (top right), the artist/album line and
   the row of buttons fade out and fold away, so the title sits just above the progress bar (with times); move the mouse
   or press a key and they come back.
7. Play a song whose title is too long for Now Playing (in or out of full screen). ✅ After a short pause
   the title scrolls slowly to the left and loops; the start of the text stays crisp and only the cut-off end fades. A title that fits doesn't move. Leave with **Esc**, **F11**, the exit button or the button under the art:
   ✅ the normal layout returns, with the side panel as it was.

## 9. Media keys and Windows media controls

1. Keyboard Play/Pause, Next, Previous keys. ✅ Work while YTPlayer is in the background.
2. Press a volume key. ✅ The Windows media flyout shows the song with art and working buttons.
   While a song plays, start a different album or playlist (or click a search result). ✅ The flyout
   switches to the new song.
3. Lock the PC (Win + L). ✅ Lock screen shows the song.
4. Bluetooth headset buttons (if you have one). ✅ Play/pause/next work.

## 10. Global hotkeys

1. **Settings → Global hotkeys**.
   ⚠️ On your PC, **Ctrl + Alt + Space is already taken by another app**. It shows
   "In use by another app" in red. Click the shortcut box, press a new combination (e.g. Ctrl + Alt + P).
   ✅ Red message goes away.
2. With another app focused, press each enabled hotkey. ✅ Play/pause, next, previous, mini player, show/hide work.
3. Set two actions to the same combo. ✅ Both say "Used twice — change one".
4. Turn off **Enable global hotkeys**. ✅ None of them respond.

## 11. ListenBrainz

1. **Settings → Scrobbling** → paste your token from <https://listenbrainz.org/settings/> → **Connect**.
   ✅ "Connected as <your username>".
2. Play a song. ✅ On your ListenBrainz profile it appears under "Playing now".
3. Keep playing past half the song (or 4 minutes). ✅ It appears as a listen, and the listen details show
   YTPlayer as the client and a music.youtube.com link.
4. A song you skip before half-way. ✅ No listen.
5. Offline test: turn Wi-Fi off, play a short song past half-way, turn Wi-Fi on.
   While offline, settings shows "1 listen(s) waiting…". ✅ Within a few minutes of reconnecting it's submitted.
6. Check `main.log`: ✅ your token never appears.

## 12. Last.fm (optional)

1. Create an API account at <https://www.last.fm/api/account/create>.
2. **Set up Last.fm** → paste key + shared secret → **Save** → **Connect Last.fm** → approve in the browser.
   ✅ "Connected as <you>", and scrobbles appear on your Last.fm profile after half a song.

## 13. Start with Windows

1. Turn on **Start with Windows** (and optionally **Start minimized**). Sign out of Windows and back in.
   ✅ YTPlayer starts (hidden in the tray if Start minimized is on).
2. Turn it off again. ✅ Gone from Task Manager → Startup apps.

## 14. Auto-update (end to end)

Requires the GitHub repository to be **public**. electron-updater can't read releases of a private repo
without shipping a token inside the app, which I didn't do. Right now the update check reports
"No published release found (the GitHub repository must be public for updates)".

When you're ready:

1. Make `hsh05/YTPlayer` public.
2. Release 0.1.0 first: `git tag v0.1.0`, `git push origin v0.1.0`. ✅ The **Release** workflow in
   GitHub Actions goes green and a release with `YTPlayer-Setup-0.1.0.exe` and `latest.yml` appears.
3. Install that 0.1.0.
4. Bump `version` in `package.json` to `0.1.1`, commit, push, `git tag v0.1.1`, `git push origin v0.1.1`.
5. Open 0.1.0 and wait ~15 s, or **Settings → Updates & about → Check now**.
   ✅ "Downloading…" then a "YTPlayer 0.1.1 is ready" banner with the changelog. Click **Restart to update**.
   ✅ App relaunches as 0.1.1.

## 15. Logs

**Settings → Updates & about → Open logs folder**. ✅ Explorer opens `%APPDATA%\YTPlayer\logs`, and `main.log`
contains no cookies or tokens (they're replaced with `[redacted]`).
