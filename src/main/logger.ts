import log from 'electron-log/main';
import { app } from 'electron';
import { dirname } from 'node:path';

log.initialize();
log.transports.file.level = 'info';
log.transports.file.maxSize = 5 * 1024 * 1024;
log.transports.console.level = app.isPackaged ? 'warn' : 'debug';
log.errorHandler.startCatching({ showDialog: false });

/** Redact anything that looks like a secret before it reaches disk. */
const SECRET = /(SAPISID|__Secure-[13]P[A-Z]*|SID|HSID|SSID|APISID|LOGIN_INFO|Authorization|Token|token|api_key|sk|session_key|pot)(["']?\s*[=:]\s*["']?)([^;"'\s,}&]+)/g;
log.hooks.push((message) => {
  message.data = message.data.map((d) => (typeof d === 'string' ? d.replace(SECRET, '$1$2[redacted]') : d));
  return message;
});

export const logsDir = (): string => dirname(log.transports.file.getFile().path);
export { log };
