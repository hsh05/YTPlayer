import { useEffect, useState, type ReactNode } from 'react';
import type { AccountChoice, AuthState, Settings as S } from '@shared/types';
import { useSettings, cleanError } from '../lib/hooks';
import { Art } from '../components/media';
import { LogOut } from '../components/icons';
import { toast } from '../ui/toast';
import { Appearance, DiscordSection, HotkeysSection, ScrobbleSection, UpdatesSection, WindowSection } from './SettingsSections';

export const set = (patch: Partial<S>): void => void window.ytp.settings.set(patch).catch((e) => toast(cleanError(e), 'error'));

export function Toggle({ label, desc, checked, onChange, disabled }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }): ReactNode {
  return (
    <label className={`setting ${disabled ? 'disabled' : ''}`}>
      <span className="setting-text">
        <span>{label}</span>
        {desc && <small>{desc}</small>}
      </span>
      <input type="checkbox" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Row({ label, desc, children }: { label: string; desc?: string; children: ReactNode }): ReactNode {
  return (
    <div className="setting">
      <span className="setting-text">
        <span>{label}</span>
        {desc && <small>{desc}</small>}
      </span>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Account({ auth }: { auth: AuthState }): ReactNode {
  const [accounts, setAccounts] = useState<AccountChoice[]>([]);
  useEffect(() => {
    if (auth.signedIn) window.ytp.auth.accounts().then(setAccounts, () => setAccounts([]));
  }, [auth.signedIn]);
  return (
    <section className="settings-section glass" id="account">
      <h2>Account</h2>
      {auth.account && (
        <div className="account-card">
          <Art src={auth.account.thumbnail} size={52} round />
          <div>
            <b>{auth.account.name}</b>
            {auth.account.handle && <div className="dim small">{auth.account.handle}</div>}
          </div>
          <button
            className="btn ghost danger"
            onClick={async () => {
              if (confirm('Sign out of YouTube Music on this PC?')) await window.ytp.auth.signOut();
            }}
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
      )}
      {accounts.length > 1 && (
        <Row label="Active account" desc="Brand accounts and channels you manage">
          <select
            value={accounts.findIndex((a) => a.selected)}
            onChange={async (e) => {
              const a = accounts[Number(e.target.value)];
              try {
                await window.ytp.auth.selectAccount({ accountIndex: a.accountIndex, pageId: a.pageId });
                toast(`Switched to ${a.name}`);
              } catch (err) {
                toast(cleanError(err), 'error');
              }
            }}
          >
            {accounts.map((a, i) => (
              <option key={i} value={i}>
                {a.name}
                {a.handle ? ` (${a.handle})` : ''}
              </option>
            ))}
          </select>
        </Row>
      )}
    </section>
  );
}

export function Settings({ auth, section }: { auth: AuthState; section?: string }): ReactNode {
  const s = useSettings();
  const ready = !!s;
  useEffect(() => {
    if (ready && section) document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [ready, section]);
  if (!s) return null;
  return (
    <div className="page settings">
      <h1 className="page-title">Settings</h1>
      <Account auth={auth} />
      <section className="settings-section glass" id="playback">
        <h2>Playback</h2>
        <Row label="Audio quality" desc="Best uses Opus up to ~160 kbps">
          <select value={s.audioQuality} onChange={(e) => set({ audioQuality: e.target.value as S['audioQuality'] })}>
            <option value="best">Best</option>
            <option value="balanced">Balanced</option>
            <option value="low">Data saver</option>
          </select>
        </Row>
      </section>
      <Appearance s={s} />
      <WindowSection s={s} />
      <DiscordSection s={s} />
      <ScrobbleSection s={s} />
      <HotkeysSection s={s} />
      <UpdatesSection s={s} />
    </div>
  );
}
