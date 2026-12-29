import { useState, type ReactNode } from 'react';

/** ipcRenderer.invoke wraps errors as "Error invoking remote method 'x': Error: msg". */
const cleanError = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');

export function SignIn({ expired, onCancel }: { expired?: boolean; onCancel?: () => void }): ReactNode {
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [paste, setPaste] = useState(false);
  return (
    <div className="signin">
      <div className="signin-orbit" aria-hidden>
        <div />
        <div />
        <div />
      </div>
      <h1>
        YT<span className="accent-text">Player</span>
      </h1>
      <p className="dim">{expired ? 'Your session expired. Sign in again to continue.' : 'A desktop player for your YouTube Music library.'}</p>
      {!paste && (
        <>
          <button
            className="btn primary big"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await window.ytp.auth.signIn().catch(() => 'cancelled' as const);
              setBusy(false);
              if (r === 'blocked') {
                setBlocked(true);
                setPaste(true);
              }
            }}
          >
            {busy ? 'Waiting for Google…' : 'Sign in with Google'}
          </button>
          <button className="btn ghost small" onClick={() => setPaste(true)}>
            Google says “This browser or app may not be secure”? Use your browser’s session
          </button>
          {onCancel && (
            <button className="btn ghost small" onClick={onCancel}>
              Not now
            </button>
          )}
          <p className="faint small">Sign-in happens on Google's own page. YTPlayer keeps the session encrypted on this PC and only ever sends it to Google.</p>
        </>
      )}
      {paste && <PasteSession blocked={blocked} onBack={() => setPaste(false)} />}
    </div>
  );
}

function PasteSession({ blocked, onBack }: { blocked: boolean; onBack: () => void }): ReactNode {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await window.ytp.auth.importSession(text);
      setText('');
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="signin-paste">
      {blocked && <p className="signin-note">Google blocked sign-in inside the app. Use the session from your normal browser instead. It takes about two minutes, once.</p>}
      <ol>
        <li>
          Open a <b>private window</b> in <b>Firefox</b> and go to <b>music.youtube.com</b>. Sign in. (Chrome and Edge work too, but may lock the session to that browser, so it can expire here within hours.)
        </li>
        <li>
          Press <kbd>F12</kbd> → <b>Network</b> tab. Type <code>browse</code> in the filter box, then click around YouTube Music (e.g. Library) until a request shows up.
        </li>
        <li>
          Right-click that request → <b>Copy Value → Copy Request Headers</b>. In Chrome or Edge: right-click → <b>Copy → Copy as cURL</b>.
        </li>
        <li>Paste it below and press <b>Sign in</b>.</li>
        <li>
          Close the private window <b>without signing out</b>. Signing out there would end this session in YTPlayer too.
        </li>
      </ol>
      <textarea
        className="signin-textarea"
        value={text}
        spellCheck={false}
        placeholder="Paste the request headers (they include a line starting with cookie:)"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.ctrlKey && text.trim()) void submit();
        }}
      />
      {error && (
        <p className="signin-error" role="alert">
          {error}
        </p>
      )}
      <div className="signin-actions">
        <button className="btn ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
        <button className="btn primary" disabled={busy || !text.trim()} onClick={() => void submit()}>
          {busy ? 'Checking with YouTube…' : 'Sign in'}
        </button>
      </div>
      <p className="faint small">
        Only the cookies are kept, encrypted on this PC, and they're only ever sent to Google/YouTube. Treat what you copied like a password: don't paste it anywhere else.
      </p>
    </div>
  );
}
