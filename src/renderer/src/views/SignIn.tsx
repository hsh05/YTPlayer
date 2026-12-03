import { useState, type ReactNode } from 'react';

export function SignIn({ expired }: { expired?: boolean }): ReactNode {
  const [busy, setBusy] = useState(false);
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
      <button
        className="btn primary big"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await window.ytp.auth.signIn().catch(() => false);
          setBusy(false);
        }}
      >
        {busy ? 'Waiting for Google…' : 'Sign in with Google'}
      </button>
      <p className="faint small">Sign-in happens on Google's own page. YTPlayer keeps the session encrypted on this PC and only ever sends it to Google.</p>
    </div>
  );
}
