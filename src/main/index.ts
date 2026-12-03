import { app } from 'electron';
import { CHROME_UA } from './env';
import { log } from './logger';

app.userAgentFallback = CHROME_UA;

app.whenReady().then(async () => {
  if (process.env.YTP_SPIKE) {
    const { runSpike } = await import('./spike');
    await runSpike();
    return;
  }
  log.info('app ready');
});
