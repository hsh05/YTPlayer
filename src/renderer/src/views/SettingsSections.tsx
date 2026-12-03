import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AppInfo, HotkeyAction, HotkeyStatus, ScrobblerStatus, Settings as S, UpdateStatus } from '@shared/types';
import { set, Row, Toggle } from './Settings';
import { useThemes, previewTheme } from '../lib/theme';
import { cleanError } from '../lib/hooks';
import { toast } from '../ui/toast';
import { Check, Download, ExternalLink, FolderOpen, RefreshCw, RotateCcw, Upload } from '../components/icons';

const open = (url: string): void => void window.ytp.app.openExternal(url);

// ---------- appearance ----------
export function Appearance({ s }: { s: S }): ReactNode {
  const themes = useThemes();
  useEffect(() => () => previewTheme(null), []);
  const swatch = (v: Record<string, string>, k: string, d: string): string => v[k] ?? d;
  return (
    <section className="settings-section glass" id="appearance">
      <h2>Appearance</h2>
      <p className="dim small">Hover a theme to preview it, click to apply. Dynamic takes its accent colour from the album art.</p>
      <div className="theme-grid" onMouseLeave={() => previewTheme(null)}>
        {themes.map((t) => (
          <button
            key={t.id}
            className={`theme-card ${s.theme === t.id ? 'on' : ''}`}
            onMouseEnter={() => previewTheme(t.id)}
            onFocus={() => previewTheme(t.id)}
            onBlur={() => previewTheme(null)}
            onClick={() => set({ theme: t.id })}
            aria-pressed={s.theme === t.id}
          >
            <span
              className={`theme-swatch ${t.dynamic ? 'dynamic' : ''}`}
              style={{
                background: swatch(t.variables, '--bg', '#07070b'),
                color: swatch(t.variables, '--text', '#eeeef6'),
                ['--sw-accent' as string]: swatch(t.variables, '--accent', '#8b7bff'),
                ['--sw-accent-2' as string]: swatch(t.variables, '--accent-2', '#3ee0d0')
              }}
            >
              <i />
              <b>Aa</b>
            </span>
            <span className="theme-name">
              {t.name}
              {s.theme === t.id && <Check size={14} />}
            </span>
            <small className="dim">{t.builtIn ? 'Built-in' : (t.author ?? 'Custom')}</small>
          </button>
        ))}
      </div>
      <div className="row-buttons">
        <button
          className="btn small"
          onClick={async () => {
            try {
              const t = await window.ytp.themes.import();
              if (t) {
                toast(`Imported “${t.name}”`);
                set({ theme: t.id });
              }
            } catch (e) {
              toast(`Import failed: ${cleanError(e)}`, 'error');
            }
          }}
        >
          <Upload size={14} /> Import theme…
        </button>
        <button className="btn small ghost" onClick={() => void window.ytp.themes.openFolder()}>
          <FolderOpen size={14} /> Open themes folder
        </button>
      </div>
      <Row label="Zoom" desc="Ctrl + / Ctrl − / Ctrl 0">
        <input
          type="range"
          className="slider"
          style={{ ['--v' as string]: `${((s.zoom - 0.5) / 1.5) * 100}%` }}
          min={50}
          max={200}
          step={5}
          value={Math.round(s.zoom * 100)}
          aria-label="Zoom"
          onChange={(e) => void window.ytp.app.zoom(Number(e.target.value) / 100)}
        />
        <span className="mono">{Math.round(s.zoom * 100)}%</span>
        <button className="icon-btn tiny" title="Reset zoom" aria-label="Reset zoom" onClick={() => void window.ytp.app.zoom('reset')}>
          <RotateCcw size={14} />
        </button>
      </Row>
    </section>
  );
}

// ---------- window / tray / startup ----------
export function WindowSection({ s }: { s: S }): ReactNode {
  return (
    <section className="settings-section glass" id="window">
      <h2>Window & startup</h2>
      <Toggle label="Close to tray" desc="Closing the window keeps music playing in the system tray" checked={s.closeToTray} onChange={(v) => set({ closeToTray: v })} />
      <Toggle label="Start with Windows" checked={s.startWithWindows} onChange={(v) => set({ startWithWindows: v })} />
      <Toggle
        label="Start minimized"
        desc="When launched with Windows, start in the tray"
        checked={s.startMinimized}
        disabled={!s.startWithWindows}
        onChange={(v) => set({ startMinimized: v })}
      />
      <Row label="Mini player" desc="Always-on-top controls. Also in the tray menu and the player bar.">
        <button className="btn small" onClick={() => void window.ytp.app.toggleMini()}>
          Toggle mini player
        </button>
      </Row>
    </section>
  );
}

// ---------- Discord ----------
export function DiscordSection({ s }: { s: S }): ReactNode {
  const d = s.discord;
  return (
    <section className="settings-section glass" id="discord">
      <h2>Discord</h2>
      <Toggle label="Show what I'm listening to" desc="Rich Presence via the Discord desktop app" checked={d.enabled} onChange={(v) => set({ discord: { ...d, enabled: v } })} />
      <Toggle label="Clear status when paused" checked={d.hideWhenPaused} disabled={!d.enabled} onChange={(v) => set({ discord: { ...d, hideWhenPaused: v } })} />
      <Toggle label="“Listen on YouTube Music” button" checked={d.showButton} disabled={!d.enabled} onChange={(v) => set({ discord: { ...d, showButton: v } })} />
    </section>
  );
}

// ---------- scrobbling ----------
export function ScrobbleSection({ s }: { s: S }): ReactNode {
  const [st, setSt] = useState<ScrobblerStatus | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [lfmOpen, setLfmOpen] = useState(false);
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  useEffect(() => {
    void window.ytp.scrobble.status().then(setSt);
    return window.ytp.scrobble.onStatus(setSt);
  }, []);
  if (!st) return null;
  const lb = st.listenbrainz;
  const lf = st.lastfm;
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(cleanError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-section glass" id="scrobbling">
      <h2>Scrobbling</h2>
      <h3 className="sub">ListenBrainz</h3>
      {lb.connected ? (
        <>
          <Row label={`Connected as ${lb.username ?? 'unknown'}`} desc={lb.error ?? (lb.queued ? `${lb.queued} listen(s) waiting to be sent` : 'Listens are submitted after half the track or 4 minutes')}>
            <button className="btn small ghost" onClick={() => lb.username && open(`https://listenbrainz.org/user/${encodeURIComponent(lb.username)}/`)}>
              <ExternalLink size={14} /> Profile
            </button>
            <button className="btn small ghost danger" onClick={() => void run(() => window.ytp.scrobble.clearListenBrainz())}>
              Disconnect
            </button>
          </Row>
          <Toggle label="Submit listens to ListenBrainz" checked={s.listenbrainz.enabled} onChange={(v) => set({ listenbrainz: { ...s.listenbrainz, enabled: v } })} />
        </>
      ) : (
        <Row label="User token" desc="Find it at listenbrainz.org/settings. Stored encrypted on this PC.">
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const r = await window.ytp.scrobble.setListenBrainzToken(token);
                if (r.ok) {
                  toast(`Connected as ${r.username}`);
                  setToken('');
                } else toast(r.error ?? 'Could not connect', 'error');
              });
            }}
          >
            <input type="password" placeholder="Paste token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
            <button className="btn small primary" disabled={busy || !token.trim()}>
              Connect
            </button>
            <button type="button" className="btn small ghost" onClick={() => open('https://listenbrainz.org/settings/')}>
              <ExternalLink size={14} />
            </button>
          </form>
        </Row>
      )}

      <h3 className="sub">Last.fm (optional)</h3>
      {lf.connected ? (
        <>
          <Row label={`Connected as ${lf.username ?? 'unknown'}`} desc={lf.error ?? (lf.queued ? `${lf.queued} scrobble(s) waiting` : undefined)}>
            <button className="btn small ghost danger" onClick={() => void run(() => window.ytp.scrobble.clearLastfm())}>
              Disconnect
            </button>
          </Row>
          <Toggle label="Scrobble to Last.fm" checked={s.lastfm.enabled} onChange={(v) => set({ lastfm: { ...s.lastfm, enabled: v } })} />
        </>
      ) : lf.configured ? (
        <Row label="API key saved" desc="Approve YTPlayer in the browser window that opens.">
          <button
            className="btn small primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await window.ytp.scrobble.connectLastfm();
                if (r.ok) toast(`Last.fm connected as ${r.username}`);
                else toast(r.error ?? 'Could not connect', 'error');
              })
            }
          >
            {busy ? 'Waiting for approval…' : 'Connect Last.fm'}
          </button>
          <button className="btn small ghost" onClick={() => void run(() => window.ytp.scrobble.clearLastfm())}>
            Remove key
          </button>
        </Row>
      ) : lfmOpen ? (
        <form
          className="lfm-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await window.ytp.scrobble.setLastfmCredentials(key, secret);
              if (r.ok) {
                setKey('');
                setSecret('');
              } else toast(r.error ?? 'Invalid key', 'error');
            });
          }}
        >
          <p className="dim small">
            Create an API account at{' '}
            <a href="#" onClick={(e) => (e.preventDefault(), open('https://www.last.fm/api/account/create'))}>
              last.fm/api/account/create
            </a>{' '}
            and paste its key and shared secret. Both are stored encrypted.
          </p>
          <input placeholder="API key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
          <input type="password" placeholder="Shared secret" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} />
          <button className="btn small primary" disabled={busy || !key || !secret}>
            Save
          </button>
        </form>
      ) : (
        <Row label="Not set up" desc="Uses your own Last.fm API key">
          <button className="btn small ghost" onClick={() => setLfmOpen(true)}>
            Set up Last.fm
          </button>
        </Row>
      )}
    </section>
  );
}

// ---------- hotkeys ----------
const ACTIONS: [HotkeyAction, string][] = [
  ['playPause', 'Play / pause'],
  ['next', 'Next track'],
  ['prev', 'Previous track'],
  ['like', 'Like / remove like'],
  ['volumeUp', 'Volume up'],
  ['volumeDown', 'Volume down'],
  ['toggleMini', 'Toggle mini player'],
  ['showApp', 'Show / hide YTPlayer']
];

const KEYMAP: Record<string, string> = {
  ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus',
  Escape: 'Esc', Enter: 'Return', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', Insert: 'Insert', Delete: 'Delete', Backspace: 'Backspace', Tab: 'Tab'
};

function accelFrom(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  let key = KEYMAP[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : /^F\d{1,2}$/.test(e.key) ? e.key : null);
  if (e.code.startsWith('Digit')) key = e.code.slice(5);
  if (e.code.startsWith('Key')) key = e.code.slice(3);
  if (!key) return null;
  const mods = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[];
  if (!mods.length && !/^F\d+$/.test(key)) return null; // a bare letter would steal typing everywhere
  return [...mods, key].join('+');
}

export const prettyAccel = (a: string): string => a.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/\+/g, ' + ').replace('Plus', '+');

const STATUS_TEXT: Record<HotkeyStatus, string> = {
  ok: '',
  disabled: '',
  failed: 'In use by another app',
  duplicate: 'Used twice — change one',
  invalid: 'Not allowed (media keys are handled by Windows)'
};

function Recorder({ value, onChange }: { value: string; onChange: (a: string) => void }): ReactNode {
  const [rec, setRec] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!rec) return;
    void window.ytp.hotkeys.suspend(true);
    const down = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) return setRec(false);
      const a = accelFrom(e);
      if (a) {
        onChange(a);
        setRec(false);
      }
    };
    addEventListener('keydown', down, true);
    return () => {
      removeEventListener('keydown', down, true);
      void window.ytp.hotkeys.suspend(false);
    };
  }, [rec]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button ref={ref} className={`kbd-btn ${rec ? 'rec' : ''}`} onClick={() => setRec(!rec)} onBlur={() => setRec(false)} title="Click, then press the new shortcut (Esc cancels)">
      {rec ? 'Press keys…' : prettyAccel(value) || 'Not set'}
    </button>
  );
}

export function HotkeysSection({ s }: { s: S }): ReactNode {
  const [status, setStatus] = useState<Partial<Record<HotkeyAction, HotkeyStatus>>>({});
  useEffect(() => {
    const t = setTimeout(() => void window.ytp.hotkeys.status().then(setStatus), 150);
    return () => clearTimeout(t);
  }, [s.hotkeys]);
  const h = s.hotkeys;
  const bind = (a: HotkeyAction, patch: Partial<{ accelerator: string; enabled: boolean }>): void =>
    set({ hotkeys: { ...h, bindings: { ...h.bindings, [a]: { ...h.bindings[a], ...patch } } } });
  return (
    <section className="settings-section glass" id="hotkeys">
      <h2>Global hotkeys</h2>
      <p className="dim small">Work even when YTPlayer is in the background. Keyboard media keys always work through Windows' media controls.</p>
      <Toggle label="Enable global hotkeys" checked={h.enabled} onChange={(v) => set({ hotkeys: { ...h, enabled: v } })} />
      {ACTIONS.map(([a, label]) => {
        const st = status[a];
        return (
          <div key={a} className={`setting hotkey ${!h.enabled ? 'disabled' : ''}`}>
            <span className="setting-text">
              <span>{label}</span>
              {st && STATUS_TEXT[st] && h.bindings[a].enabled && <small className="warn">{STATUS_TEXT[st]}</small>}
            </span>
            <div className="setting-control">
              <Recorder value={h.bindings[a].accelerator} onChange={(acc) => bind(a, { accelerator: acc, enabled: true })} />
              <input
                type="checkbox"
                className="switch"
                aria-label={`Enable ${label} hotkey`}
                checked={h.bindings[a].enabled}
                disabled={!h.enabled}
                onChange={(e) => bind(a, { enabled: e.target.checked })}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}

// ---------- updates + about ----------
export function useUpdates(): UpdateStatus | null {
  const [u, setU] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    void window.ytp.updates.status().then(setU);
    return window.ytp.updates.onStatus(setU);
  }, []);
  return u;
}

export function UpdatesSection({ s }: { s: S }): ReactNode {
  const u = useUpdates();
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => void window.ytp.app.info().then(setInfo), []);
  const text: Record<UpdateStatus['state'], string> = {
    idle: 'Up to date as far as we know',
    checking: 'Checking for updates…',
    available: `Version ${u?.version} is available`,
    downloading: `Downloading ${u?.version ?? 'update'}… ${u?.progress ?? 0}%`,
    ready: `Version ${u?.version} is ready to install`,
    none: "You're on the latest version",
    error: `Update check failed: ${u?.error ?? 'unknown error'}`,
    dev: 'Updates are disabled in development builds'
  };
  return (
    <section className="settings-section glass" id="updates">
      <h2>Updates & about</h2>
      <Row label={`YTPlayer ${info?.version ?? ''}`} desc={u ? text[u.state] : undefined}>
        {u?.state === 'ready' ? (
          <button className="btn small primary" onClick={() => void window.ytp.updates.install()}>
            <Download size={14} /> Restart to update
          </button>
        ) : (
          <button className="btn small" disabled={u?.state === 'checking' || u?.state === 'downloading' || u?.state === 'dev'} onClick={() => void window.ytp.updates.check()}>
            <RefreshCw size={14} /> Check now
          </button>
        )}
      </Row>
      {u?.notes && (u.state === 'ready' || u.state === 'downloading') && (
        <details className="changelog" open>
          <summary>What's new in {u.version}</summary>
          <pre>{u.notes}</pre>
        </details>
      )}
      <Toggle label="Check for updates automatically" desc="On launch and every 6 hours" checked={s.updates.autoCheck} onChange={(v) => set({ updates: { autoCheck: v } })} />
      <Row label="Logs" desc={info?.logsPath}>
        <button className="btn small ghost" onClick={() => void window.ytp.app.openLogs()}>
          <FolderOpen size={14} /> Open logs folder
        </button>
      </Row>
      <Row label="Source code" desc="MIT licensed">
        <button className="btn small ghost" onClick={() => open('https://github.com/hsh05/YTPlayer')}>
          <ExternalLink size={14} /> GitHub
        </button>
      </Row>
    </section>
  );
}
