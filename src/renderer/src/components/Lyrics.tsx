import type { ReactNode } from 'react';
import { Mic2 } from './icons';

export function Lyrics(_: { big?: boolean }): ReactNode {
  return (
    <div className="center-fill empty">
      <Mic2 size={28} />
      <p className="dim">Lyrics</p>
    </div>
  );
}
