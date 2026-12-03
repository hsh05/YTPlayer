// Runs Google's BotGuard VM in a real Chromium page and mints WebPO tokens on request.
import { BotGuardClient, getChallenge } from 'bgutils-js/botguard';
type IntegrityTokenData = Parameters<typeof import('bgutils-js/webpo').WebPoMinter.create>[0];
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

interface Bridge {
  fetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: string }>;
}
const bridge = (window as unknown as { bgBridge: Bridge }).bgBridge;

// fetch-compatible wrapper that routes through the main process (no CORS, allow-listed hosts only).
const proxyFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
  const res = await bridge.fetch(url, { method: init?.method, headers, body: typeof init?.body === 'string' ? init.body : undefined });
  return new Response(res.body, { status: res.status });
}) as typeof fetch;

let minter: WebPoMinter | null = null;
let expiresAt = 0;
let initializing: Promise<void> | null = null;

async function init(): Promise<void> {
  const challenge = await getChallenge({ requestKey: REQUEST_KEY, fetchFunction: proxyFetch });
  const script = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
  if (!script) throw new Error('BotGuard interpreter missing');
  // eslint-disable-next-line no-new-func
  new Function(script)();

  const client = await BotGuardClient.create({
    program: challenge.program!,
    globalName: challenge.globalName!,
    globalObject: window
  });
  const webPoSignalOutput: Parameters<typeof WebPoMinter.create>[1] = [];
  const botguardResponse = await client.snapshot({ webPoSignalOutput });

  const itRes = await proxyFetch(buildURL('GenerateIT'), {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify([REQUEST_KEY, botguardResponse])
  });
  const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = (await itRes.json()) as [string, number, number, string];
  const it: IntegrityTokenData = { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken };
  if (!integrityToken) throw new Error('No integrity token');
  minter = await WebPoMinter.create(it, webPoSignalOutput);
  expiresAt = Date.now() + Math.max(60, (estimatedTtlSecs ?? 3600) - (mintRefreshThreshold ?? 300)) * 1000;
}

async function ensure(): Promise<WebPoMinter> {
  if (!minter || Date.now() > expiresAt) {
    minter = null;
    initializing ??= init().finally(() => (initializing = null));
    await initializing;
  }
  return minter!;
}

(window as unknown as Record<string, unknown>).__mint = async (binding: string): Promise<string> => {
  const m = await ensure();
  return m.mintAsWebsafeString(binding);
};
(window as unknown as Record<string, unknown>).__bgReady = true;
