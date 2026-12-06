import Redis from 'ioredis';

// Redis is an optimisation (throttling, caching). The API keeps working without it.
let client = null;
if (process.env.REDIS_URL) {
  client = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true, enableOfflineQueue: false });
  client.on('error', () => {});
  client.connect().catch(() => { client = null; });
}

export async function cached(key, ttlSec, fn) {
  try {
    if (client) {
      const hit = await client.get(key);
      if (hit) return JSON.parse(hit);
    }
  } catch {}
  const val = await fn();
  try { if (client) await client.set(key, JSON.stringify(val), 'EX', ttlSec); } catch {}
  return val;
}

/** Returns attempts made in the window (0 if Redis unavailable). */
export async function hit(key, windowSec) {
  try {
    if (!client) return 0;
    const n = await client.incr(key);
    if (n === 1) await client.expire(key, windowSec);
    return n;
  } catch { return 0; }
}
export const clear = async (key) => { try { await client?.del(key); } catch {} };
