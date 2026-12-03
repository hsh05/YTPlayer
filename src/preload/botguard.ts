// Preload for the hidden BotGuard window. It exposes exactly one capability:
// a fetch proxy to the main process, which only allows Google's attestation endpoints.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bgBridge', {
  fetch: (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) =>
    ipcRenderer.invoke('bg:fetch', url, init) as Promise<{ status: number; body: string }>
});
