import Redis from "ioredis";

declare global {
  // eslint-disable-next-line no-var
  var __hiRedis: Redis | null | undefined;
}

export function isHuaweiRedisConfigured(): boolean {
  return Boolean(process.env.HUAWEI_REDIS_HOST?.trim());
}

export function getHuaweiRedis(): Redis | null {
  if (!isHuaweiRedisConfigured()) return null;
  if (globalThis.__hiRedis !== undefined) return globalThis.__hiRedis;

  try {
    const client = new Redis({
      host: process.env.HUAWEI_REDIS_HOST!.trim(),
      port: Number(process.env.HUAWEI_REDIS_PORT || 6379),
      password: process.env.HUAWEI_REDIS_PASSWORD || undefined,
      connectTimeout: 2500,
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    client.on("error", () => {
      // Graceful fallback
    });
    globalThis.__hiRedis = client;
    return client;
  } catch {
    globalThis.__hiRedis = null;
    return null;
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const client = getHuaweiRedis();
  if (!client) return null;
  try {
    if (client.status === "wait") await client.connect();
    const raw = await client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function redisSetJson(key: string, value: unknown, ttlSec: number): Promise<boolean> {
  const client = getHuaweiRedis();
  if (!client) return false;
  try {
    if (client.status === "wait") await client.connect();
    await client.set(key, JSON.stringify(value), "EX", ttlSec);
    return true;
  } catch {
    return false;
  }
}

export async function redisDel(key: string): Promise<void> {
  const client = getHuaweiRedis();
  if (!client) return;
  try {
    if (client.status === "wait") await client.connect();
    await client.del(key);
  } catch {
    // ignore
  }
}

export async function pingHuaweiRedis(): Promise<{ connected: boolean; latencyMs: number }> {
  const client = getHuaweiRedis();
  if (!client) return { connected: false, latencyMs: 0 };
  const t0 = performance.now();
  try {
    if (client.status === "wait") await client.connect();
    await client.ping();
    return { connected: true, latencyMs: Math.max(1, Math.round(performance.now() - t0)) };
  } catch {
    return { connected: false, latencyMs: Math.round(performance.now() - t0) };
  }
}
