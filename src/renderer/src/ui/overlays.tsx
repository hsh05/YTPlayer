// Context menu, modal dialogs and toasts, rendered once at the app root.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ListPlus, Plus, X } from 'lucide-react';
import type { MediaItem, Track } from '@shared/types';
import { dismiss, toast, toastStore } from './toast';
import { cleanError } from '../lib/hooks';

// ---------- context menu ----------

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}
interface MenuState {
  x: number;
  y: number;
  items: (MenuItem | 'sep')[];
}
let menu: MenuState | null = null;
const menuL = new Set<() => void>();
const setMenu = (m: MenuState | null): void => {
  menu = m;
  menuL.forEach((l) => l());
};
export function openMenu(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: (MenuItem | 'sep')[]): void {
  e.preventDefault();
  e.stopPropagation();
  setMenu({ x: e.clientX, y: e.clientY, items });
}

function ContextMenu(): ReactNode {
  const m = useSyncExternalStore((l) => (menuL.add(l), () => void menuL.delete(l)), () => menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    if (!m || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(m.x, innerWidth - r.width - 8), y: Math.min(m.y, innerHeight - r.height - 8) });
    ref.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [m]);
  useEffect(() => {
    if (!m) return;
    const close = (): void => setMenu(null);
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    addEventListener('pointerdown', close);
    addEventListener('blur', close);
    addEventListener('resize', close);
    addEventListener('keydown', key);
    return () => {
      removeEventListener('pointerdown', close);
      removeEventListener('blur', close);
      removeEventListener('resize', close);
      removeEventListener('keydown', key);
    };
  }, [m]);
  if (!m) return null;
  return (
    <div className="menu glass" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()}>
      {m.items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={it.danger ? 'danger' : ''}
            disabled={it.disabled}
            onClick={() => {
              setMenu(null);
              it.onClick();
            }}
          >
            <span className="menu-icon">{it.icon}</span>
            {it.label}
          </button>
        )
      )}
    </div>
  );
}

// ---------- modal ----------

let modal: ReactNode = null;
const modalL = new Set<() => void>();
export const showModal = (n: ReactNode): void => {
  modal = n;
  modalL.forEach((l) => l());
};
export const closeModal = (): void => showModal(null);

function Modal(): ReactNode {
  const m = useSyncExternalStore((l) => (modalL.add(l), () => void modalL.delete(l)), () => modal);
  useEffect(() => {
    if (!m) return;
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && closeModal());
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [m]);
  if (!m) return null;
  return (
    <div className="modal-scrim" onPointerDown={closeModal}>
      <div className="modal glass" role="dialog" aria-modal onPointerDown={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-close" aria-label="Close" onClick={closeModal}>
          <X size={18} />
        </button>
        {m}
      </div>
    </div>
  );
}

export function AddToPlaylist({ tracks }: { tracks: Track[] }): ReactNode {
  const [lists, setLists] = useState<MediaItem[] | null>(null);
  const [err, setErr] = useState<string>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    window.ytp.music.editablePlaylists().then(setLists, (e) => setErr(cleanError(e)));
  }, []);
  const ids = tracks.map((t) => t.videoId);
  const add = async (p: MediaItem): Promise<void> => {
    setBusy(true);
    try {
      await window.ytp.music.addToPlaylist(p.id, ids);
      toast(`Added to "${p.title}"`);
      closeModal();
    } catch (e) {
      toast(`Couldn't add: ${cleanError(e)}`, 'error');
      setBusy(false);
    }
  };
  const create = async (): Promise<void> => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await window.ytp.music.createPlaylist(name.trim(), ids);
      toast(`Created "${name.trim()}"`);
      closeModal();
    } catch (e) {
      toast(`Couldn't create playlist: ${cleanError(e)}`, 'error');
      setBusy(false);
    }
  };
  return (
    <div className="atp">
      <h2>Add to playlist</h2>
      <p className="dim">{tracks.length === 1 ? tracks[0].title : `${tracks.length} songs`}</p>
      <form
        className="atp-new"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <input placeholder="New playlist name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} />
        <button className="btn" disabled={busy || !name.trim()}>
          <Plus size={16} /> Create
        </button>
      </form>
      <div className="atp-list">
        {err && <p className="error">{err}</p>}
        {!lists && !err && <div className="spinner" />}
        {lists?.map((p) => (
          <button key={p.id} className="atp-item" disabled={busy} onClick={() => void add(p)}>
            {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <span className="atp-ph"><ListPlus size={18} /></span>}
            <span>
              <b>{p.title}</b>
              {p.subtitle && <small>{p.subtitle}</small>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- toasts ----------

function Toasts(): ReactNode {
  const ts = useSyncExternalStore(toastStore.subscribe, toastStore.get);
  return (
    <div className="toasts" aria-live="polite">
      {ts.map((t) => (
        <div key={t.id} className={`toast glass ${t.kind}`} onClick={() => dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Overlays(): ReactNode {
  return (
    <>
      <ContextMenu />
      <Modal />
      <Toasts />
    </>
  );
}
