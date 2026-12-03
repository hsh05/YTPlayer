import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './styles/theme.css';
import './styles/app.css';
import { App } from './App';
import { player } from './player/PlayerService';
import { initTheme } from './lib/theme';
import { router } from './lib/router';

initTheme();

addEventListener('error', (e) => window.ytp.app.logError(`${e.message} @ ${e.filename}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => window.ytp.app.logError(`unhandled: ${(e.reason as Error)?.stack ?? e.reason}`));

// Space toggles playback unless the user is typing or on a button.
addEventListener('keydown', (e) => {
  const el = e.target as HTMLElement;
  const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
  // Zoom: Ctrl + / Ctrl - / Ctrl 0 (works everywhere, including inputs).
  if (e.ctrlKey && !e.altKey && !e.metaKey) {
    const d = e.key === '=' || e.key === '+' ? 'in' : e.key === '-' ? 'out' : e.key === '0' ? 'reset' : null;
    if (d) {
      e.preventDefault();
      void window.ytp.app.zoom(d);
      return;
    }
  }
  if (e.ctrlKey && !e.altKey && e.key === ',') {
    e.preventDefault();
    router.go({ name: 'settings' });
    return;
  }
  if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space' && el.tagName !== 'BUTTON' && el.getAttribute('role') !== 'button') {
    e.preventDefault();
    player.toggle();
  }
});

void player.restore();
createRoot(document.getElementById('root')!).render(<App />);

// Dev builds expose internals for the automated screenshot pass (src/main/devshot.ts).
void window.ytp.app.info().then(async (i) => {
  if (!i.isDev) return;
  (window as unknown as { __ytp: unknown }).__ytp = { router, player };
});
