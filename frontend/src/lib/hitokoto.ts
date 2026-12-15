'use client';

const CACHE_KEY = 'nova:hitokoto:next';
const REQUEST_THROTTLE_MS = 5000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const FALLBACK_LINE = '星星发亮，是为了让每个人有一天都能找到属于自己的星星。';

let lastRequestAt = 0;
let pending: Promise<string> | null = null;
let lastGood: string | null = null;

function readCache(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { text?: unknown; expiresAt?: unknown };
    if (typeof parsed.text === 'string' && parsed.text.trim() && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
      return parsed.text;
    }
  } catch {
    // Ignore storage failures.
  }
  return null;
}

function writeCache(text: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ text, expiresAt: Date.now() + CACHE_TTL_MS }));
  } catch {
    // Ignore storage failures.
  }
}

async function requestHitokoto(): Promise<string> {
  try {
    const response = await fetch('https://v1.hitokoto.cn/?max_length=26', {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error('hitokoto request failed');
    const data = (await response.json()) as { hitokoto?: unknown };
    if (typeof data.hitokoto !== 'string' || !data.hitokoto.trim()) throw new Error('empty hitokoto');
    const text = data.hitokoto.trim();
    lastGood = text;
    writeCache(text);
    return text;
  } catch {
    return lastGood ?? readCache() ?? FALLBACK_LINE;
  }
}

/**
 * Fetch one hitokoto sentence. Uses a localStorage cache and a 5s request throttle;
 * falls back to the last line when the network is unavailable.
 */
export function hitokoto(): Promise<string> {
  const cached = readCache();
  if (cached) {
    lastGood = cached;
    return Promise.resolve(cached);
  }
  if (pending) return pending;
  const now = Date.now();
  if (now - lastRequestAt < REQUEST_THROTTLE_MS) {
    return Promise.resolve(lastGood ?? FALLBACK_LINE);
  }
  lastRequestAt = now;
  pending = requestHitokoto().finally(() => {
    pending = null;
  });
  return pending;
}
