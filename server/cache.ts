import NodeCache from 'node-cache';
import { createClient } from 'redis';
import { ENV } from './_core/env';

/**
 * S 級升級：內存緩存系統
 * 使用 node-cache 實現簡單的內存緩存
 * 
 * 緩存策略：
 * - 讀取操作（getMembers、getEvents）：只作短暫 15 秒 fallback cache
 * - 寫入操作：立即清除相關緩存
 * - 緩存命中率預期：80%+
 */

// 可變資料只作短暫 fallback cache；寫入流程仍會主動清除，避免跨 instance
// 或 Socket 暫時失效時把舊資料保留數分鐘。
export const cache = new NodeCache({ stdTTL: 15, checkperiod: 5 });
const inFlightRequests = new Map<string, Promise<unknown>>();
type RedisClient = ReturnType<typeof createClient>;
let redisClientPromise: Promise<RedisClient | null> | null = null;
let redisUnavailable = false;

async function getRedisClient(): Promise<RedisClient | null> {
  if (!ENV.redisUrl || redisUnavailable) return null;
  if (!redisClientPromise) {
    redisClientPromise = (async () => {
      const client = createClient({ url: ENV.redisUrl });
      client.on('error', error => {
        console.warn('[Redis cache] connection error:', error instanceof Error ? error.message : error);
      });
      try {
        await client.connect();
        console.log('[Redis cache] connected');
        return client;
      } catch (error) {
        redisUnavailable = true;
        console.warn('[Redis cache] unavailable; using local NodeCache fallback:', error instanceof Error ? error.message : error);
        return null;
      }
    })();
  }
  return redisClientPromise;
}

/** True only when REDIS_URL is configured and the shared client is connected. */
export async function isSharedCacheReady(): Promise<boolean> {
  return (await getRedisClient()) !== null;
}

// 緩存鍵定義
export const CACHE_KEYS = {
  MEMBERS: 'members',
  EVENTS: 'events',
  EVENTS_BY_DATE: (date: string) => `events:${date}`,
  ATTENDANCE: (eventId: number) => `attendance:${eventId}`,
  HOLIDAYS: 'holidays',
  SYSTEM_DATA: 'system_data',
  BAND_MEMBERS: (bandId: number) => `band:${bandId}:members`,
  BAND_EVENTS: (bandId: number) => `band:${bandId}:events`,
  BAND_EVENTS_RANGE: (bandId: number, rangeKey: string) => `band:${bandId}:events:range:${rangeKey}`,
  BAND_EVENTS_BY_DATE: (bandId: number, date: string) => `band:${bandId}:events:${date}`,
  BAND_ATTENDANCE: (bandId: number, eventId: number) => `band:${bandId}:attendance:${eventId}`,
  BAND_UNREAD_NOTIFICATIONS: (bandId: number) => `band:${bandId}:notifications:unread`,
  BAND_HOLIDAYS: (bandId: number) => `band:${bandId}:holidays`,
} as const;

/**
 * 獲取緩存值
 */
export function getFromCache<T>(key: string): T | undefined {
  return cache.get<T>(key);
}

/** Shared cache operations are intentionally async and optional so local development does not require Redis. */
export async function getFromSharedCache<T>(key: string): Promise<T | undefined> {
  const client = await getRedisClient();
  if (!client) return undefined;
  try {
    const value = await client.get(key);
    return value === null ? undefined : JSON.parse(value) as T;
  } catch (error) {
    console.warn('[Redis cache] read failed:', error instanceof Error ? error.message : error);
    return undefined;
  }
}

export async function setInSharedCache<T>(key: string, value: T, ttlSeconds = 15): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;
  try {
    await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch (error) {
    console.warn('[Redis cache] write failed:', error instanceof Error ? error.message : error);
  }
}

export async function deleteFromSharedCache(key: string): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;
  try {
    await client.del(key);
  } catch (error) {
    console.warn('[Redis cache] delete failed:', error instanceof Error ? error.message : error);
  }
}

export async function clearSharedCacheByPrefix(prefix: string): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;
  try {
    const keys: string[] = [];
    for await (const key of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      keys.push(key);
    }
    if (keys.length > 0) await client.del(keys);
  } catch (error) {
    console.warn('[Redis cache] prefix delete failed:', error instanceof Error ? error.message : error);
  }
}

/**
 * 設置緩存值
 */
export function setInCache<T>(key: string, value: T, ttl?: number): void {
  if (ttl !== undefined) {
    cache.set(key, value, ttl);
  } else {
    cache.set(key, value);
  }
}

/**
 * 刪除緩存值
 */
export function deleteFromCache(key: string): void {
  cache.del(key);
}

/**
 * 清除所有緩存
 */
export function clearAllCache(): void {
  cache.flushAll();
}

/**
 * 清除特定前綴的緩存（例如清除所有 events:* 的緩存）
 */
export function clearCacheByPrefix(prefix: string): void {
  const keys = cache.keys();
  keys.forEach((key: string) => {
    if (key.startsWith(prefix)) {
      cache.del(key);
    }
  });
}

/**
 * 獲取緩存統計信息
 */
export function getCacheStats() {
  return {
    keys: cache.keys().length,
    stats: cache.getStats(),
  };
}

/**
 * 緩存裝飾器（用於自動緩存函數結果）
 */
export function withCache<T>(
  key: string,
  fn: () => Promise<T>,
  ttl?: number
): Promise<T> {
  // 檢查緩存
  const cached = getFromCache<T>(key);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }

  // 執行函數並緩存結果
  return fn().then(result => {
    setInCache(key, result, ttl);
    return result;
  });
}

/**
 * 合併同一 key 的並行 cache miss。第一個請求完成後，所有等待中的呼叫
 * 共用同一個結果；錯誤會在 finally 後移除，下一次仍可正常重試。
 */
export function withInFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const request = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, request);
  return request;
}

export default cache;
