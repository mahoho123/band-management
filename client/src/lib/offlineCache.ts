import type { QueryClient, QueryKey } from "@tanstack/react-query";
import superjson from "superjson";

const STORAGE_KEY = "band-management-query-cache-v1";
const CACHE_VERSION = 1;
const MAX_ENTRIES = 24;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

// 只保存可重新從 API 驗證的 Band/workspace 查詢；刻意排除 auth、login
// 及 mutation，避免把登入狀態或可重播的寫入操作放入本地儲存。
const CACHEABLE_QUERY_PARTS = new Set([
  "getSystemData",
  "getMembers",
  "getEvents",
  "getHolidays",
  "getUnreadNotifications",
  "list",
  "manageList",
]);

type PersistedQuery = {
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
};

type PersistedState = {
  version: number;
  entries: PersistedQuery[];
};

function isCacheable(queryKey: QueryKey) {
  return queryKey.some(part => typeof part === "string" && CACHEABLE_QUERY_PARTS.has(part));
}

function readState(): PersistedState {
  if (typeof window === "undefined") return { version: CACHE_VERSION, entries: [] };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? superjson.parse<PersistedState>(raw) : null;
    if (!parsed || parsed.version !== CACHE_VERSION || !Array.isArray(parsed.entries)) {
      return { version: CACHE_VERSION, entries: [] };
    }
    const now = Date.now();
    return {
      version: CACHE_VERSION,
      entries: parsed.entries.filter(entry => now - entry.updatedAt <= MAX_AGE_MS),
    };
  } catch {
    return { version: CACHE_VERSION, entries: [] };
  }
}

function writeState(state: PersistedState) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, superjson.stringify(state));
  } catch {
    // Private browsing/quota errors should never block the app.
  }
}

export function restoreOfflineQueryCache(queryClient: QueryClient) {
  const state = readState();
  for (const entry of state.entries) {
    if (!isCacheable(entry.queryKey)) continue;
    queryClient.setQueryData(entry.queryKey, entry.data, { updatedAt: entry.updatedAt });
  }
}

export function persistOfflineQuery(queryKey: QueryKey, data: unknown, updatedAt = Date.now()) {
  if (!isCacheable(queryKey)) return;
  const state = readState();
  const key = JSON.stringify(queryKey);
  const entries = state.entries.filter(entry => JSON.stringify(entry.queryKey) !== key);
  entries.unshift({ queryKey, data, updatedAt });
  writeState({ version: CACHE_VERSION, entries: entries.slice(0, MAX_ENTRIES) });
}

export function clearOfflineQueryCache() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors.
  }
}
